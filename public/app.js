document.addEventListener('DOMContentLoaded', () => {
    const views = {
        initial: document.getElementById('view-initial'),
        hostWait: document.getElementById('view-host-wait'),
        hostActive: document.getElementById('view-host-active'),
        clientJoin: document.getElementById('view-client-join'),
        clientActive: document.getElementById('view-client-active')
    };

    function showView(viewId) {
        Object.values(views).forEach(v => {
            if (v) v.classList.remove('active');
        });
        if (views[viewId]) views[viewId].classList.add('active');
    }

    // Reload action
    document.getElementById('logo-refresh').addEventListener('click', () => {
        window.location.reload();
    });

    // Mobile detection — phones skip straight to Join Session
    const isMobile = /Android|iPhone|iPad|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
    if (isMobile) {
        document.getElementById('btn-host').style.display = 'none';
        showView('clientJoin');
    }

    /* WebSocket Setup */
    let ws = null;
    const connectWebSocket = (onOpen) => {
        if (ws) ws.close();
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}`;
        ws = new WebSocket(wsUrl);
        ws.onopen = onOpen;
    };

    /* ---- HOST LOGIC ---- */
    const btnHost = document.getElementById('btn-host');
    const sessionCodeEl = document.getElementById('session-code');
    const urlDisplay = document.getElementById('url-display');

    // Dashboard Elements will be queried dynamically based on clientId.

    btnHost.addEventListener('click', () => {
        showView('hostWait');
        urlDisplay.textContent = window.location.href;

        connectWebSocket(() => {
            ws.send(JSON.stringify({ type: 'create' }));
        });

        let connectedCount = 0;
        ws.onmessage = (event) => {
            const data = JSON.parse(event.data);
            if (data.type === 'created') {
                sessionCodeEl.textContent = data.code;
                document.getElementById('active-session-code').textContent = data.code;
                if (data.ip) {
                    urlDisplay.textContent = `https://${data.ip}:${data.port}`;
                }
            } else if (data.type === 'client_connected') {
                const indicator = document.getElementById('indicator-' + data.clientId);
                if (indicator) indicator.classList.add('connected');
                connectedCount++;

                if (connectedCount >= 2) {
                    document.getElementById('waiting-status').style.display = 'none';
                }
                showView('hostActive');
            } else if (data.type === 'peer_disconnected') {
                const indicator = document.getElementById('indicator-' + data.clientId);
                if (indicator) indicator.classList.remove('connected');
                connectedCount = Math.max(0, connectedCount - 1);

                if (connectedCount < 2) {
                    document.getElementById('waiting-status').style.display = 'block';
                }
            } else if (data.type === 'sensor-data') {
                updateHostDashboard(data.clientId, data.payload);
            } else if (data.type === 'flap-detected') {
                showFlapOverlay();
                if (window.flappyGame) window.flappyGame.jump();
            }
        };
    });

    function updateHostDashboard(clientId, payload) {
        const { orientation, acceleration } = payload;

        const phoneModel = document.getElementById('phone-model-' + clientId);
        const valAlpha = document.getElementById('val-alpha-' + clientId);
        const valBeta = document.getElementById('val-beta-' + clientId);
        const valGamma = document.getElementById('val-gamma-' + clientId);
        const valAccX = document.getElementById('val-acc-x-' + clientId);
        const valAccY = document.getElementById('val-acc-y-' + clientId);
        const valAccZ = document.getElementById('val-acc-z-' + clientId);
        const valAccInterval = document.getElementById('val-acc-interval-' + clientId);

        if (orientation) {
            valAlpha.textContent = (orientation.alpha || 0).toFixed(2);
            valBeta.textContent = (orientation.beta || 0).toFixed(2);
            valGamma.textContent = (orientation.gamma || 0).toFixed(2);

            // Rotate phone model
            const rx = orientation.beta || 0;
            const ry = orientation.gamma || 0;
            const rz = orientation.alpha ? -orientation.alpha : 0;

            phoneModel.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg)`;
        }

        if (acceleration) {
            if (acceleration.x !== null) valAccX.textContent = acceleration.x.toFixed(2);
            if (acceleration.y !== null) valAccY.textContent = acceleration.y.toFixed(2);
            if (acceleration.z !== null) valAccZ.textContent = acceleration.z.toFixed(2);
            if (acceleration.interval !== null) valAccInterval.textContent = acceleration.interval.toFixed(1);
        }
    }

    /* ---- FLAP OVERLAY ---- */
    function showFlapOverlay() {
        const overlay = document.getElementById('flap-overlay');
        if (!overlay) return;
        overlay.classList.remove('flap-show');
        // Force reflow to restart animation
        void overlay.offsetWidth;
        overlay.classList.add('flap-show');
    }

    /* ---- FLAPPY BIRD GAME ENGINE ---- */
    class FlappyGame {
        constructor() {
            this.canvas = document.getElementById('game-canvas');
            if (!this.canvas) return;
            this.ctx = this.canvas.getContext('2d');
            this.gameOverEl = document.getElementById('game-over');
            this.finalScoreEl = document.getElementById('final-score');
            this.currentScoreEl = document.getElementById('current-score');
            this.btnRestart = document.getElementById('btn-restart');

            // Fixed internal resolution for consistent physics
            this.canvas.width = 400;
            this.canvas.height = 600;

            this.gravity = 0.45;
            this.lift = -8;
            this.bird = {
                x: 80,
                y: 300,
                velocity: 0,
                width: 50,
                height: 35
            };

            this.pipes = [];
            this.pipeWidth = 60;
            this.pipeGap = 160;
            this.pipeSpeed = 2.5;
            this.frameCount = 0;
            this.score = 0;
            this.isGameOver = false;

            // Load assets
            this.birdImg = new Image();
            this.birdImg.src = 'm-rainbow.svg';
            this.towerImg = new Image();
            this.towerImg.src = 'singapore.svg';

            this.btnRestart.onclick = () => this.reset();

            this.loop = this.loop.bind(this);
            requestAnimationFrame(this.loop);
        }

        jump() {
            if (this.isGameOver) return;
            this.bird.velocity = this.lift;
        }

        reset() {
            this.bird.y = 300;
            this.bird.velocity = 0;
            this.pipes = [];
            this.score = 0;
            this.frameCount = 0;
            this.isGameOver = false;
            this.gameOverEl.style.display = 'none';
        }

        draw() {
            // Draw gradient background
            this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

            // Draw Pipes (Towers)
            this.pipes.forEach(pipe => {
                // Top tower (inverted)
                this.ctx.save();
                this.ctx.translate(pipe.x + this.pipeWidth, pipe.top);
                this.ctx.scale(-1, -1);
                this.ctx.drawImage(this.towerImg, 0, 0, this.pipeWidth, pipe.top);
                this.ctx.restore();

                // Bottom tower
                this.ctx.drawImage(this.towerImg, pipe.x, this.canvas.height - pipe.bottom, this.pipeWidth, pipe.bottom);
            });

            // Draw Bird (Rainbow)
            this.ctx.drawImage(this.birdImg, this.bird.x, this.bird.y, this.bird.width, this.bird.height);

            this.currentScoreEl.textContent = this.score;
        }

        update() {
            if (this.isGameOver) return;

            this.bird.velocity += this.gravity;
            this.bird.y += this.bird.velocity;

            // Collision with floor/ceiling
            if (this.bird.y + this.bird.height > this.canvas.height || this.bird.y < 0) {
                this.endGame();
            }

            // Move pipes
            if (this.frameCount % 90 === 0) {
                const pipeTop = Math.random() * (this.canvas.height - this.pipeGap - 100) + 50;
                this.pipes.push({
                    x: this.canvas.width,
                    top: pipeTop,
                    bottom: this.canvas.height - pipeTop - this.pipeGap,
                    passed: false
                });
            }

            this.pipes.forEach((pipe, index) => {
                pipe.x -= this.pipeSpeed;

                // Score detection
                if (!pipe.passed && pipe.x < this.bird.x) {
                    this.score++;
                    pipe.passed = true;
                }

                // Collision detection
                if (
                    this.bird.x + this.bird.width - 5 > pipe.x &&
                    this.bird.x + 5 < pipe.x + this.pipeWidth &&
                    (this.bird.y + 5 < pipe.top || this.bird.y + this.bird.height - 5 > this.canvas.height - pipe.bottom)
                ) {
                    this.endGame();
                }

                // Remove off-screen pipes
                if (pipe.x + this.pipeWidth < 0) {
                    this.pipes.splice(index, 1);
                }
            });

            this.frameCount++;
        }

        endGame() {
            this.isGameOver = true;
            this.gameOverEl.style.display = 'flex';
            this.finalScoreEl.textContent = this.score;
        }

        loop() {
            this.update();
            this.draw();
            requestAnimationFrame(this.loop);
        }
    }

    // Initialize game when host connection is established
    window.flappyGame = new FlappyGame();

    /* ---- CLIENT LOGIC ---- */
    const btnJoin = document.getElementById('btn-join');
    const btnConnect = document.getElementById('btn-connect');
    const inputCode = document.getElementById('input-code');
    const joinError = document.getElementById('join-error');
    const pillMode = document.getElementById('pill-mode');

    btnJoin.addEventListener('click', () => {
        showView('clientJoin');
    });

    async function requestPermissions() {
        let granted = true;
        if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
            try {
                const permissionState = await DeviceOrientationEvent.requestPermission();
                if (permissionState !== 'granted') granted = false;
            } catch (err) {
                console.error(err);
                granted = false;
            }
        }

        if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
            try {
                const permissionState = await DeviceMotionEvent.requestPermission();
                if (permissionState !== 'granted') granted = false;
            } catch (err) {
                console.error(err);
                granted = false;
            }
        }
        return granted;
    }

    btnConnect.addEventListener('click', async () => {
        const code = inputCode.value.trim().toUpperCase();
        if (code.length !== 4) {
            joinError.textContent = 'Please enter a 4-letter code.';
            return;
        }

        const permitted = await requestPermissions();
        if (!permitted) {
            joinError.textContent = 'Sensor permissions denied. Ensure you are on HTTPS and allow access.';
            return;
        }
        joinError.textContent = '';
        btnConnect.disabled = true;
        btnConnect.textContent = 'Connecting...';

        connectWebSocket(() => {
            ws.send(JSON.stringify({ type: 'join', code }));
        });

        ws.onmessage = (event) => {
            const data = JSON.parse(event.data);
            if (data.type === 'joined_success') {
                showView('clientActive');
                startSensors();
            } else if (data.type === 'error') {
                joinError.textContent = data.message;
                btnConnect.disabled = false;
                btnConnect.textContent = 'Connect';
                ws.close();
            } else if (data.type === 'peer_disconnected') {
                alert('Host disconnected.');
                window.location.reload();
            }
        };

        ws.onclose = () => {
            // If the connection drops (e.g. phone locked, host killed session),
            // return to join view so user can reconnect
            showView('clientJoin');
            btnConnect.disabled = false;
            btnConnect.textContent = 'Connect';
            joinError.textContent = 'Connection lost. Please reconnect.';
        };
    });

    let lastSendTime = 0;
    const THROTTLE_MS = 50; // send 20 times a second max

    let latestOrientation = {};
    let latestAcceleration = {};

    function sendSensorData() {
        if (!ws || ws.readyState !== WebSocket.OPEN) return;
        const now = Date.now();
        if (now - lastSendTime >= THROTTLE_MS) {
            ws.send(JSON.stringify({
                type: 'sensor-data',
                payload: {
                    orientation: latestOrientation,
                    acceleration: latestAcceleration
                }
            }));
            lastSendTime = now;
        }
        requestAnimationFrame(sendSensorData);
    }

    function startSensors() {
        pillMode.textContent = 'Gyrometer + Accelerometer';

        window.addEventListener('deviceorientation', (event) => {
            latestOrientation = {
                alpha: event.alpha,
                beta: event.beta,
                gamma: event.gamma
            };
        });

        window.addEventListener('devicemotion', (event) => {
            const acc = event.accelerationIncludingGravity || event.acceleration;
            if (acc) {
                latestAcceleration = {
                    x: acc.x || 0,
                    y: acc.y || 0,
                    z: acc.z || 0,
                    interval: event.interval
                };
            }
        });

        // Start transmission loop
        requestAnimationFrame(sendSensorData);
    }
});
