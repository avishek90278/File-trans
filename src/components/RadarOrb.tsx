import { Laptop, Lock, Radio, Smartphone, Tablet, Wifi } from 'lucide-react';
import type { ActiveTransport, ConnectedPeerInfo, NearbyPeerInfo } from '../types.ts';

interface RadarOrbProps {
  nickname: string;
  senderPin: string | null;
  peers: ConnectedPeerInfo[];
  nearbyPeers: NearbyPeerInfo[];
  activeTransport: ActiveTransport;
  localServerAvailable: boolean;
  onJoinNearbyPin: (pin: string) => void;
  onOpenOfflinePairing: () => void;
}

function getDeviceIcon(kind: string) {
  if (kind === 'phone') return <Smartphone size={14} />;
  if (kind === 'tablet') return <Tablet size={14} />;
  return <Laptop size={14} />;
}

export function RadarOrb({
  nickname,
  senderPin,
  peers,
  nearbyPeers,
  activeTransport,
  localServerAvailable,
  onJoinNearbyPin,
  onOpenOfflinePairing,
}: RadarOrbProps) {
  const isTransferring = peers.some((p) => p.state === 'transferring');
  const totalVisible = peers.length + nearbyPeers.length;

  // Deterministic orbit positions for nodes
  const plotNode = (index: number, total: number, ringPct: number) => {
    const angle = (index / Math.max(1, total)) * Math.PI * 2 - Math.PI / 3;
    return {
      left: `${50 + Math.cos(angle) * ringPct}%`,
      top: `${50 + Math.sin(angle) * ringPct}%`,
    };
  };

  return (
    <div className="telemetry-panel radar-panel" aria-label="Local Mesh Radar">
      <div className="telemetry-head">
        <div>
          <div className="telemetry-kicker">SPATIAL MESH</div>
          <div className="telemetry-title">AirShare Radar</div>
        </div>
        <span className={`signal-pill ${isTransferring ? 'live' : peers.length > 0 ? 'connected' : ''}`}>
          <span className="signal-pulse" />
          {isTransferring ? 'BEAMING' : peers.length > 0 ? `${peers.length} LINKED` : nearbyPeers.length > 0 ? `${nearbyPeers.length} NEARBY` : 'SCANNING'}
        </span>
      </div>

      <div className={`radar-stage ${isTransferring ? 'beaming' : ''}`}>
        <div className="radar-ring r1" />
        <div className="radar-ring r2" />
        <div className="radar-ring r3" />
        <div className="radar-crosshair h" />
        <div className="radar-crosshair v" />
        <div className="radar-sweep" />

        {/* Center self node */}
        <div className="radar-core" title={nickname}>
          <Radio size={18} />
          <span className="radar-core-label">YOU</span>
        </div>

        {/* Connected P2P peers (inner orbit) */}
        {peers.map((peer, idx) => {
          const pos = plotNode(idx, peers.length, 28);
          return (
            <div
              key={peer.peerId}
              className={`radar-node connected ${peer.state === 'transferring' ? 'active' : ''}`}
              style={pos}
              title={`${peer.nickname} (${peer.safetyCode})`}
            >
              <span className="radar-node-dot">
                <Lock size={11} />
              </span>
              <span className="radar-node-name">{peer.nickname}</span>
            </div>
          );
        })}

        {/* Nearby LAN devices discovered via server.mjs (outer orbit) */}
        {nearbyPeers.map((np, idx) => {
          const pos = plotNode(idx, nearbyPeers.length, 41);
          const canJoin = !!np.roomPin;
          return (
            <button
              key={np.clientId}
              type="button"
              className={`radar-node nearby ${canJoin ? 'joinable' : ''}`}
              style={pos}
              onClick={() => canJoin && onJoinNearbyPin(np.roomPin!)}
              title={canJoin ? `Tap to join ${np.nickname} (PIN ${np.roomPin})` : `${np.nickname} is nearby`}
            >
              <span className="radar-node-dot">{getDeviceIcon(np.deviceKind)}</span>
              <span className="radar-node-name">
                {np.nickname}
                {np.roomPin ? ` · ${np.roomPin}` : ''}
              </span>
            </button>
          );
        })}
      </div>

      <div className="radar-footer">
        <div className="radar-meta-line">
          <Wifi size={13} />
          <span>
            {senderPin
              ? `Broadcasting PIN ${senderPin}`
              : localServerAvailable
                ? 'LAN auto-discovery listening'
                : activeTransport === 'offline-sdp'
                  ? 'Zero-internet manual SDP mode'
                  : 'Cloud signaling standby'}
          </span>
        </div>
        {totalVisible === 0 && (
          <button type="button" className="micro-link-btn" onClick={onOpenOfflinePairing}>
            Pair offline via QR &rarr;
          </button>
        )}
      </div>
    </div>
  );
}
