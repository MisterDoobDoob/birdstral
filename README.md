# Birdstral 🐦

A WebSocket-based web application to stream gyroscope and accelerometer data over your local network between devices.

## Setup
First, make sure to generate your self-signed SSL credentials since device movement APIs strictly require HTTPS.

Run the following command inside this directory:
```bash
openssl req -nodes -new -x509 -keyout key.pem -out cert.pem -days 365 -subj "/CN=localhost"
```

Then install the dependencies:
```bash
npm install
```

## Running the Server
You can start the server manually by running:
```bash
node server.js
```

### Note on Dynamic Ports
This application dynamically allocates available network ports to avoid `EADDRINUSE` port collision errors between runs.
When you start the server, look at your console output, which will specify exactly which ports were allocated:

Example Output:
```
HTTP Server running on port 62137

================================
HTTPS Server running on port 62138
Local Access:  https://localhost:62138
Device Access: https://192.168.0.108:62138
Note: Accept the self-signed certificate warning on your phone!
================================
```

## How to Sync

**1. On the Laptop (Host):**
Open your browser to the local `Local Access` URL output by the terminal script (e.g. `https://localhost:62138`).
Click on **Host Session** and note down the 4-letter session code.

**2. On the Phone (Client):**
Open your mobile browser to the `Device Access` IP shown by the terminal (e.g. `https://192.168.0.108:62138`).
Click on **Join Session** in the UI and enter your 4-letter session code. 
Grant access to your device's motion & orientation sensors, and your mobile data will instantly begin piping to your laptop!

**3. Second Phone (Optional):**
Birdstral supports up to 2 phones streaming tracking data simultaneously! Simply repeat the process on another phone using the same session code. The dashboard will automatically update to display both metrics side-by-side.
