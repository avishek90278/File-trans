import { useState } from 'react';
import { Moon, Plus, RotateCcw, Sun, Trash2 } from 'lucide-react';
import type { AppSettings, IceServerConfig, TransportMode } from '../types.ts';

interface SettingsViewProps {
  settings: AppSettings;
  localServerAvailable: boolean;
  onUpdateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
  onResetIceServers: () => void;
  onNotify: (msg: string) => void;
}

export function SettingsView({
  settings,
  localServerAvailable,
  onUpdateSetting,
  onResetIceServers,
  onNotify,
}: SettingsViewProps) {
  const [iceUrl, setIceUrl] = useState('');
  const [iceUser, setIceUser] = useState('');
  const [iceCred, setIceCred] = useState('');

  const addIceServer = () => {
    const trimmed = iceUrl.trim();
    if (!trimmed) {
      onNotify('Enter a stun: or turn: server URL');
      return;
    }
    if (!/^(stuns?|turns?):/i.test(trimmed)) {
      onNotify('URL must start with stun:, stuns:, turn:, or turns:');
      return;
    }
    const next: IceServerConfig = { urls: trimmed };
    if (iceUser.trim()) next.username = iceUser.trim();
    if (iceCred.trim()) next.credential = iceCred.trim();
    onUpdateSetting('iceServers', [...settings.iceServers, next]);
    setIceUrl('');
    setIceUser('');
    setIceCred('');
    onNotify('ICE server added');
  };

  const removeIceServer = (index: number) => {
    const next = settings.iceServers.filter((_, i) => i !== index);
    onUpdateSetting('iceServers', next);
    onNotify('ICE server removed');
  };

  const toggleRow = (
    id: string,
    label: string,
    desc: string,
    checked: boolean,
    onChange: (val: boolean) => void
  ) => (
    <div className="settings-row">
      <div>
        <label htmlFor={id} className="settings-label" style={{ cursor: 'pointer' }}>
          {label}
        </label>
        <div className="settings-desc">{desc}</div>
      </div>
      <label className="switch">
        <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="switch-track" />
      </label>
    </div>
  );

  return (
    <section className="card" aria-label="Settings and Security">
      <div className="section-header">
        <div>
          <div className="section-title">Settings &amp; Security</div>
          <div className="section-sub">Preferences persist locally on this device</div>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => onUpdateSetting('theme', settings.theme === 'dark' ? 'light' : 'dark')}
        >
          {settings.theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          {settings.theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
        </button>
      </div>

      <div className="field">
        <label className="field-label" htmlFor="setting-nickname">
          Device Nickname (shown to peers)
        </label>
        <input
          id="setting-nickname"
          type="text"
          maxLength={32}
          className="input"
          value={settings.nickname}
          onChange={(e) => onUpdateSetting('nickname', e.target.value)}
          placeholder="e.g. Avishek's Phone"
        />
      </div>

      <div className="settings-list">
        {toggleRow(
          'setting-e2ee',
          'End-to-End Encryption (AES-256-GCM)',
          'ECDH P-256 key exchange with authenticated encryption on every chunk & chat message',
          settings.e2ee,
          (v) => onUpdateSetting('e2ee', v)
        )}

        {settings.e2ee && (
          <div className="field" style={{ paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
            <label className="field-label" htmlFor="setting-passphrase">
              Optional Shared Passphrase (extra E2EE lock)
            </label>
            <input
              id="setting-passphrase"
              type="password"
              className="input"
              value={settings.e2eePassphrase}
              onChange={(e) => onUpdateSetting('e2eePassphrase', e.target.value)}
              placeholder="Leave empty for automatic ECDH key exchange"
            />
          </div>
        )}

        {toggleRow(
          'setting-compression',
          'Stream Compression (gzip)',
          'Automatically compresses text, JSON, code, CSV, and logs before transfer',
          settings.compression,
          (v) => onUpdateSetting('compression', v)
        )}

        {toggleRow(
          'setting-room-mode',
          'Multi-Receiver Room Mode',
          'Allow multiple peers to connect to your 5-digit PIN concurrently',
          settings.roomMode,
          (v) => onUpdateSetting('roomMode', v)
        )}

        {toggleRow(
          'setting-keep-room',
          'Keep Room Open After Clearing Queue',
          'Stay paired for chat or follow-up file batches',
          settings.keepRoomOpen,
          (v) => onUpdateSetting('keepRoomOpen', v)
        )}

        {toggleRow(
          'setting-autodownload',
          'Auto-Download Incoming Files',
          'Trigger browser download automatically when each file finishes',
          settings.autodownload,
          (v) => onUpdateSetting('autodownload', v)
        )}

        {toggleRow(
          'setting-sound',
          'Audio Sound Chimes',
          'Play gentle Web Audio cues on transfer start, request, and completion',
          settings.sound,
          (v) => onUpdateSetting('sound', v)
        )}

        {toggleRow(
          'setting-vibrate',
          'Haptic Vibration',
          'Vibrate mobile devices on incoming requests and completed transfers',
          settings.vibrate,
          (v) => onUpdateSetting('vibrate', v)
        )}
      </div>

      <div className="divider">Signaling Transport</div>

      <div className="field">
        <label className="field-label" htmlFor="setting-transport">
          Connection Signaling Mode
        </label>
        <select
          id="setting-transport"
          className="select"
          value={settings.transportMode}
          onChange={(e) => onUpdateSetting('transportMode', e.target.value as TransportMode)}
        >
          <option value="auto">
            Auto ({localServerAvailable ? 'Local Hotspot WS detected' : 'PeerJS Cloud'})
          </option>
          <option value="peerjs">PeerJS Cloud Signaling (Internet)</option>
          <option value="local-ws">Local Hotspot WebSocket Server (server.mjs)</option>
          <option value="offline-sdp">Manual Offline QR Pairing (Zero server)</option>
        </select>
      </div>

      {(settings.transportMode === 'local-ws' || settings.localSignalingUrl) && (
        <div className="field">
          <label className="field-label" htmlFor="setting-ws-url">
            Custom Local Signaling URL (optional)
          </label>
          <input
            id="setting-ws-url"
            type="text"
            className="input mono"
            value={settings.localSignalingUrl}
            onChange={(e) => onUpdateSetting('localSignalingUrl', e.target.value)}
            placeholder="ws://192.168.43.1:3000/ws"
          />
        </div>
      )}

      <div className="divider">STUN / TURN Servers</div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {settings.iceServers.map((srv, idx) => (
          <div key={`${String(srv.urls)}-${idx}`} className="ice-server-item">
            <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
              <div className="mono" style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {Array.isArray(srv.urls) ? srv.urls.join(', ') : srv.urls}
              </div>
              {srv.username && (
                <div className="section-sub">User: {srv.username} (TURN credentials configured)</div>
              )}
            </div>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 28, height: 28, flexShrink: 0 }}
              onClick={() => removeIceServer(idx)}
              aria-label={`Remove ${String(srv.urls)}`}
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))}
      </div>

      <div className="sub-panel">
        <div className="field-label">Add STUN or TURN Server</div>
        <input
          type="text"
          className="input mono"
          placeholder="turn:relay.example.com:3478 or stun:..."
          value={iceUrl}
          onChange={(e) => setIceUrl(e.target.value)}
        />
        <div className="field-row">
          <input
            type="text"
            className="input"
            placeholder="Username (TURN optional)"
            value={iceUser}
            onChange={(e) => setIceUser(e.target.value)}
          />
          <input
            type="password"
            className="input"
            placeholder="Credential (TURN optional)"
            value={iceCred}
            onChange={(e) => setIceCred(e.target.value)}
          />
        </div>
        <div className="btn-row">
          <button type="button" className="btn btn-sm" onClick={addIceServer}>
            <Plus size={14} /> Add Server
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onResetIceServers}>
            <RotateCcw size={14} /> Reset Defaults
          </button>
        </div>
      </div>
    </section>
  );
}
