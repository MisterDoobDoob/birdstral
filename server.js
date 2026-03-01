const express = require('express');
const https = require('https');
const http = require('http');
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Hardcoded ports
let HTTP_PORT = 8007;
let HTTPS_PORT = 8008;

const privateKey = fs.readFileSync(path.join(__dirname, 'key.pem'), 'utf8');
const certificate = fs.readFileSync(path.join(__dirname, 'cert.pem'), 'utf8');
const pems = { private: privateKey, cert: certificate };

const app = express();
app.use(express.static(path.join(__dirname, 'public')));

// Create an HTTPS server
const httpsServer = https.createServer({
    key: pems.private,
    cert: pems.cert
}, app);

// Create an HTTP server that redirects to HTTPS
const httpServer = http.createServer((req, res) => {
    const host = req.headers['host'] ? req.headers['host'].split(':')[0] : 'localhost';
    if (HTTPS_PORT) {
        res.writeHead(301, { "Location": "https://" + host + ":" + HTTPS_PORT + req.url });
    } else {
        res.writeHead(503);
    }
    res.end();
});

// Setup WebSocket server
const wss = new WebSocket.Server({ server: httpsServer });

const sessions = new Map();

// Book-close gesture detection constants
const FLAT_THRESHOLD = 25;       // |gamma| < 25° = phone is flat (slightly more lenient)
const UPRIGHT_THRESHOLD = 45;    // |gamma| > 45° = phone is upright (easier to reach)
const BUMP_THRESHOLD = 6;        // |accel.x| > 6 = slight bump (more sensitive, was 10)
const FLAT_MEMORY_MS = 2500;     // how long "was flat" stays valid
const BUMP_MEMORY_MS = 1000;     // how long a bump stays valid
const CORRELATION_WINDOW_MS = 1500; // both phones must go upright/bump within this window
const GESTURE_COOLDOWN_MS = 500;    // prevent re-triggers (reduced from 3000 for rapid flaps)

wss.on('connection', (ws) => {
    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);
            switch (data.type) {
                case 'create':
                    // Generate a 4-letter code
                    const code = Math.random().toString(36).substring(2, 6).toUpperCase();
                    sessions.set(code, {
                        host: ws,
                        clients: [],
                        phoneState: {
                            0: { lastFlatTime: null, lastBumpTime: null, uprightTime: null },
                            1: { lastFlatTime: null, lastBumpTime: null, uprightTime: null }
                        },
                        lastGestureTime: 0
                    });
                    ws.sessionCode = code;
                    ws.role = 'host';
                    const ip = getLocalIp();
                    ws.send(JSON.stringify({ type: 'created', code, ip, port: HTTPS_PORT }));
                    break;
                case 'join':
                    const sessionCode = data.code.toUpperCase();
                    if (sessions.has(sessionCode)) {
                        const session = sessions.get(sessionCode);
                        if (session.clients.length < 2) {
                            const usedIds = session.clients.map(c => c.clientId);
                            const clientId = usedIds.includes(0) ? 1 : 0;
                            session.clients.push(ws);
                            ws.sessionCode = sessionCode;
                            ws.role = 'client';
                            ws.clientId = clientId;
                            ws.send(JSON.stringify({ type: 'joined_success', clientId }));
                            if (session.host) {
                                session.host.send(JSON.stringify({ type: 'client_connected', clientId }));
                            }
                        } else {
                            ws.send(JSON.stringify({ type: 'error', message: 'Session full (2 phones max)' }));
                        }
                    } else {
                        ws.send(JSON.stringify({ type: 'error', message: 'Invalid code' }));
                    }
                    break;
                case 'sensor-data':
                    if (ws.role === 'client' && ws.sessionCode) {
                        const session = sessions.get(ws.sessionCode);
                        if (session && session.host) {
                            // Relay data to host dashboard
                            session.host.send(JSON.stringify({ type: 'sensor-data', clientId: ws.clientId, payload: data.payload }));

                            const now = Date.now();
                            const state = session.phoneState[ws.clientId];

                            // 1. Orientation tracking (gamma)
                            const gamma = data.payload.orientation && data.payload.orientation.gamma;
                            if (gamma !== null && gamma !== undefined) {
                                const absGamma = Math.abs(gamma);
                                if (absGamma < FLAT_THRESHOLD) {
                                    state.lastFlatTime = now;
                                    state.uprightTime = null;
                                }
                                if (absGamma > UPRIGHT_THRESHOLD && state.lastFlatTime && (now - state.lastFlatTime) < FLAT_MEMORY_MS) {
                                    if (!state.uprightTime) state.uprightTime = now;
                                }
                            }

                            // 2. Bump tracking (acceleration x)
                            const accel = data.payload.acceleration;
                            if (accel) {
                                const absX = Math.abs(accel.x || 0);
                                if (absX > BUMP_THRESHOLD) {
                                    state.lastBumpTime = now;
                                }
                            }

                            // 3. Coordination check: Both phones must be upright AND bump recently
                            const otherId = ws.clientId === 0 ? 1 : 0;
                            const otherState = session.phoneState[otherId];

                            const bothUpright = state.uprightTime && otherState.uprightTime &&
                                Math.abs(state.uprightTime - otherState.uprightTime) < CORRELATION_WINDOW_MS;

                            const bothBumped = state.lastBumpTime && (now - state.lastBumpTime) < BUMP_MEMORY_MS &&
                                otherState.lastBumpTime && (now - otherState.lastBumpTime) < BUMP_MEMORY_MS;

                            if (bothUpright && bothBumped) {
                                if (now - session.lastGestureTime > GESTURE_COOLDOWN_MS) {
                                    session.lastGestureTime = now;
                                    session.host.send(JSON.stringify({ type: 'flap-detected' }));
                                    console.log(`[${ws.sessionCode}] 🐦 FLAP DETECTED!`);
                                    // Reset states
                                    [0, 1].forEach(id => {
                                        session.phoneState[id] = { lastFlatTime: null, lastBumpTime: null, uprightTime: null };
                                    });
                                }
                            }
                        }
                    }
                    break;
            }
        } catch (e) {
            console.error('Error parsing message', e);
        }
    });

    ws.on('close', () => {
        if (ws.sessionCode && sessions.has(ws.sessionCode)) {
            const session = sessions.get(ws.sessionCode);
            if (ws.role === 'host') {
                session.clients.forEach(c => {
                    c.send(JSON.stringify({ type: 'peer_disconnected' }));
                    c.close();
                });
                sessions.delete(ws.sessionCode);
            } else if (ws.role === 'client') {
                if (session.host) {
                    session.host.send(JSON.stringify({ type: 'peer_disconnected', clientId: ws.clientId }));
                }
                session.clients = session.clients.filter(c => c !== ws);
            }
        }
    });
});

// Ports declared above

// Find local IP for helpful console output
const getLocalIp = () => {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address;
            }
        }
    }
    return 'localhost';
};

httpServer.listen(HTTP_PORT, '0.0.0.0', () => {
    console.log(`HTTP Server running on port ${HTTP_PORT}`);

    httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
        const ip = getLocalIp();
        console.log(`\n================================`);
        console.log(`HTTPS Server running on port ${HTTPS_PORT}`);
        console.log(`Local Access:  https://localhost:${HTTPS_PORT}`);
        console.log(`Device Access: https://${ip}:${HTTPS_PORT}`);
        console.log(`Note: Accept the self-signed certificate warning on your phone!`);
        console.log(`================================\n`);
    });
});
