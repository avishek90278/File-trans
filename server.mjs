import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import express from 'express';
import { WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
const PORT = Number(process.argv[2] || process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

function getLocalIPv4Addresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const name of Object.keys(interfaces)) {
    const nets = interfaces[name] || [];
    for (const net of nets) {
      if (net.family === 'IPv4' && !net.internal) {
        addresses.push(net.address);
      }
    }
  }
  return Array.from(new Set(addresses));
}

const app = express();

app.get('/api/server-info', (_req, res) => {
  const addresses = getLocalIPv4Addresses();
  const primary = addresses[0] || 'localhost';
  res.json({
    available: true,
    port: PORT,
    addresses,
    wsPath: '/ws',
    recommendedUrl: `http://${primary}:${PORT}`,
  });
});

// Ensure service worker is never served stale by HTTP cache
app.get('/sw.js', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  next();
});

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res
      .status(503)
      .send('AirShare build output not found. Run "npm run build" first, then restart "npm run start:hotspot".');
  });
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

/** @type {Map<string, import('ws').WebSocket>} pin -> host socket */
const hostsByPin = new Map();
/** @type {Map<string, import('ws').WebSocket>} peerId -> socket */
const socketsById = new Map();
/** @type {Map<string, { clientId: string, clientKey: string, nickname: string, deviceKind: string, roomPin: string | null }>} */
const presenceById = new Map();
let nextClientSeq = 1;

function sendJson(ws, payload) {
  if (ws && ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastNearbyPeers() {
  const all = Array.from(presenceById.values());
  for (const [id, ws] of socketsById.entries()) {
    if (ws.readyState === ws.OPEN) {
      const selfKey = presenceById.get(id)?.clientKey || id;
      const seenKeys = new Set();
      const peers = all.filter((p) => {
        if (p.clientId === id || p.clientKey === selfKey) return false;
        if (seenKeys.has(p.clientKey)) return false;
        seenKeys.add(p.clientKey);
        return true;
      });
      sendJson(ws, { type: 'nearby-peers', peers });
    }
  }
}

wss.on('connection', (ws) => {
  const clientId = `local-${Date.now().toString(36)}-${nextClientSeq++}`;
  /** @type {string | null} */
  let hostedPin = null;
  socketsById.set(clientId, ws);

  sendJson(ws, { type: 'welcome', clientId });
  sendJson(ws, {
    type: 'nearby-peers',
    peers: Array.from(presenceById.values()).filter((p) => p.clientId !== clientId),
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }

    if (msg.type === 'presence') {
      const nickname = String(msg.nickname || 'AirShare Device').slice(0, 32);
      const deviceKind = String(msg.deviceKind || 'device').slice(0, 16);
      const clientKey = String(msg.clientKey || clientId).slice(0, 64);
      const roomPin =
        msg.roomPin && /^\d{5}$/.test(String(msg.roomPin)) ? String(msg.roomPin) : null;
      presenceById.set(clientId, { clientId, clientKey, nickname, deviceKind, roomPin });
      broadcastNearbyPeers();
      return;
    }

    if (msg.type === 'register') {
      const pin = String(msg.pin || '').trim();
      if (!/^\d{5}$/.test(pin)) {
        sendJson(ws, { type: 'error', message: 'Invalid 5-digit PIN' });
        return;
      }
      if (hostsByPin.has(pin) && hostsByPin.get(pin) !== ws) {
        sendJson(ws, { type: 'pin-taken', pin });
        return;
      }
      if (hostedPin && hostsByPin.get(hostedPin) === ws) {
        hostsByPin.delete(hostedPin);
      }
      hostedPin = pin;
      hostsByPin.set(pin, ws);
      const existing = presenceById.get(clientId);
      if (existing) {
        existing.roomPin = pin;
        broadcastNearbyPeers();
      }
      sendJson(ws, { type: 'registered', pin, clientId });
      return;
    }

    if (msg.type === 'join') {
      const pin = String(msg.pin || '').trim();
      const hostWs = hostsByPin.get(pin);
      if (!hostWs || hostWs.readyState !== hostWs.OPEN) {
        sendJson(ws, { type: 'peer-unavailable', pin });
        return;
      }
      const hostId = [...socketsById.entries()].find(([, s]) => s === hostWs)?.[0];
      if (!hostId) {
        sendJson(ws, { type: 'peer-unavailable', pin });
        return;
      }
      sendJson(ws, { type: 'joined', pin, hostId });
      sendJson(hostWs, { type: 'peer-joined', peerId: clientId, pin });
      return;
    }

    if (msg.type === 'signal' && msg.targetId) {
      const targetWs = socketsById.get(String(msg.targetId));
      if (targetWs && targetWs.readyState === targetWs.OPEN) {
        sendJson(targetWs, {
          type: 'signal',
          fromId: clientId,
          payload: msg.payload,
        });
      }
    }
  });

  ws.on('close', () => {
    socketsById.delete(clientId);
    const hadPresence = presenceById.delete(clientId);
    if (hostedPin && hostsByPin.get(hostedPin) === ws) {
      hostsByPin.delete(hostedPin);
    }
    if (hadPresence) {
      broadcastNearbyPeers();
    }
  });
});

server.listen(PORT, HOST, () => {
  const addresses = getLocalIPv4Addresses();
  console.log('\nAirShare P2P Local Hotspot Server running (0 KB internet required):');
  console.log(`  Local:    http://localhost:${PORT}`);
  for (const addr of addresses) {
    console.log(`  Network:  http://${addr}:${PORT}`);
  }
  console.log(`  Signal:   ws://<ip>:${PORT}/ws\n`);
});
