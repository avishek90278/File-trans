import { useRef, useState } from 'react';
import {
  Copy,
  Eye,
  FolderPlus,
  Lock,
  Pause,
  Play,
  Plus,
  Radio,
  Send,
  Share2,
  Trash2,
  Upload,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  ActiveTransport,
  AppSettings,
  ConnectedPeerInfo,
  PreviewTarget,
  QueuedFile,
} from '../types.ts';
import { extractDroppedFiles, formatBytes, formatTime } from '../utils/format.ts';
import { QrCode } from './QrCode.tsx';
import { FileThumb } from './FileThumb.tsx';
import { PinDigits } from './PinSlots.tsx';
import { RadialProgress } from './RadialProgress.tsx';

interface SendViewProps {
  queue: QueuedFile[];
  settings: AppSettings;
  activeTransport: ActiveTransport;
  senderPin: string | null;
  roomStatus: 'idle' | 'starting' | 'ready' | 'error';
  roomError: string | null;
  peers: ConnectedPeerInfo[];
  onAddFiles: (files: File[]) => void;
  onAddQueuedFiles: (items: QueuedFile[]) => void;
  onRemoveFile: (index: number) => void;
  onClearQueue: () => void;
  onStartRoom: () => void;
  onStopRoom: () => void;
  onSwitchToPeerJs: () => void;
  onUpdateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
  onTogglePause: (peerId: string) => void;
  onCancelPeer: (peerId: string) => void;
  onDisconnectPeer: (peerId: string) => void;
  onSendQueueToPeer: (peerId: string) => void;
  onPreview: (target: PreviewTarget) => void;
  onCopy: (text: string, label: string) => void;
  onShareLink: (pin: string) => void;
  onOpenOfflinePairing: () => void;
  onGoHotspot: () => void;
}

export function SendView({
  queue,
  settings,
  activeTransport,
  senderPin,
  roomStatus,
  roomError,
  peers,
  onAddFiles,
  onAddQueuedFiles,
  onRemoveFile,
  onClearQueue,
  onStartRoom,
  onStopRoom,
  onSwitchToPeerJs,
  onUpdateSetting,
  onTogglePause,
  onCancelPeer,
  onDisconnectPeer,
  onSendQueueToPeer,
  onPreview,
  onCopy,
  onShareLink,
  onOpenOfflinePairing,
  onGoHotspot,
}: SendViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const totalQueueSize = queue.reduce((acc, f) => acc + f.size, 0);
  const senderPeers = peers.filter((p) => p.role === 'sender');

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onAddFiles(Array.from(e.target.files));
    }
    e.target.value = '';
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    const items = await extractDroppedFiles(e.dataTransfer);
    if (items.length > 0) {
      onAddQueuedFiles(items);
    }
  };

  const handlePointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    e.currentTarget.style.setProperty('--mx', `${x.toFixed(1)}%`);
    e.currentTarget.style.setProperty('--my', `${y.toFixed(1)}%`);
  };

  const openQueuePreview = (index: number) => {
    onPreview({
      index,
      items: queue.map((q) => ({
        name: q.name,
        relativePath: q.relativePath,
        size: q.size,
        type: q.type,
        fileOrBlob: q.file,
      })),
    });
  };

  const deepLink = senderPin
    ? `${window.location.origin}${window.location.pathname}?pin=${senderPin}`
    : '';

  return (
    <section className="card" aria-label="Send files">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="sr-only"
        onChange={handleFileInput}
        aria-label="Choose files to send"
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        className="sr-only"
        onChange={handleFileInput}
        aria-label="Choose folder to send"
        {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
      />

      {queue.length === 0 ? (
        <div
          className={`drop-zone ${dragOver ? 'dragover' : ''}`}
          onMouseMove={handlePointerMove}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => void handleDrop(e)}
          onClick={() => fileInputRef.current?.click()}
        >
          <div className="portal-orb" aria-hidden="true">
            <Upload size={26} />
          </div>
          <div className="drop-title">Drop files or folders to beam</div>
          <div className="drop-sub">
            Zero-server WebRTC transfer with AES-256-GCM encryption, gzip streaming, and SHA-256 integrity checks.
          </div>
          <div className="drop-actions" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="btn btn-sm" onClick={() => fileInputRef.current?.click()}>
              <Plus size={15} /> Select Files
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => folderInputRef.current?.click()}>
              <FolderPlus size={15} /> Add Folder
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onStartRoom}>
              <Radio size={15} /> Start Room (Chat Only)
            </button>
          </div>
        </div>
      ) : (
        <div
          className={`drop-zone compact ${dragOver ? 'dragover' : ''}`}
          onMouseMove={handlePointerMove}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => void handleDrop(e)}
        >
          <div>
            <div className="drop-title tabular" style={{ fontSize: '1rem' }}>
              Queue &bull; {queue.length} file{queue.length === 1 ? '' : 's'} ({formatBytes(totalQueueSize)})
            </div>
            <div className="drop-sub">Drop additional files or folders anywhere</div>
          </div>
          <div className="drop-actions" style={{ marginTop: 0 }}>
            <button type="button" className="btn btn-sm" onClick={() => fileInputRef.current?.click()}>
              <Plus size={14} /> Add Files
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => folderInputRef.current?.click()}>
              <FolderPlus size={14} /> Add Folder
            </button>
            <button type="button" className="btn btn-danger-ghost btn-sm" onClick={onClearQueue}>
              <Trash2 size={14} /> Clear
            </button>
          </div>
        </div>
      )}

      {queue.length > 0 && (
        <div className="file-list" aria-label="Queued files">
          {queue.map((item, idx) => (
            <div key={item.id} className="file-item">
              <div className="file-item-left">
                <FileThumb fileOrBlob={item.file} name={item.name} mime={item.type} />
                <div className="file-meta">
                  <div className="file-name" title={item.relativePath}>
                    {item.relativePath}
                  </div>
                  <div className="file-sub tabular">{formatBytes(item.size)}</div>
                </div>
              </div>
              <div className="file-item-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => openQueuePreview(idx)}
                  aria-label={`Preview ${item.name}`}
                >
                  <Eye size={13} /> Preview
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 32, height: 32 }}
                  onClick={() => onRemoveFile(idx)}
                  aria-label={`Remove ${item.name}`}
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Room & Transport Quick Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.8rem', cursor: 'pointer', color: 'var(--text-secondary)' }}>
          <input
            type="checkbox"
            checked={settings.roomMode}
            onChange={(e) => onUpdateSetting('roomMode', e.target.checked)}
          />
          <Users size={14} />
          Multi-receiver room mode
        </label>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenOfflinePairing}>
            <WifiOff size={13} /> Offline QR Pair
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onGoHotspot}>
            Hotspot Hub
          </button>
        </div>
      </div>

      {/* Signaling Room Error Banner */}
      {roomStatus === 'error' && roomError && (
        <div className="sub-panel" style={{ borderColor: 'var(--danger)' }} role="alert">
          <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--danger)' }}>
            Could not open signaling room
          </div>
          <div className="section-sub">{roomError}</div>
          <div className="btn-row">
            <button type="button" className="btn btn-sm" onClick={onStartRoom}>
              Retry
            </button>
            {activeTransport === 'local-ws' && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onSwitchToPeerJs}>
                Use PeerJS Cloud
              </button>
            )}
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenOfflinePairing}>
              <WifiOff size={13} /> Offline QR Pair
            </button>
          </div>
        </div>
      )}

      {/* Optical Host PIN & Viewfinder QR */}
      {(senderPin || roomStatus === 'starting') && (
        <div className="pin-panel">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            <span className="pin-label">Broadcast PIN or Optical QR</span>
            <span className="badge badge-primary mono">
              {activeTransport === 'local-ws' ? 'LOCAL WS' : activeTransport === 'offline-sdp' ? 'OFFLINE SDP' : 'PEERJS CLOUD'}
            </span>
          </div>

          <PinDigits pin={senderPin} onClick={() => senderPin && onCopy(senderPin, 'PIN')} />

          {deepLink && <QrCode value={deepLink} size={156} label={`QR code for PIN ${senderPin}`} />}

          <div className="btn-row" style={{ width: '100%' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!senderPin}
              onClick={() => senderPin && onCopy(senderPin, 'PIN')}
            >
              <Copy size={14} /> Copy PIN
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!senderPin}
              onClick={() => senderPin && onShareLink(senderPin)}
            >
              <Share2 size={14} /> Share Link
            </button>
            <button type="button" className="btn btn-danger-ghost btn-sm" onClick={onStopRoom}>
              Stop Room
            </button>
          </div>
          <div className="section-sub">
            {roomStatus === 'starting'
              ? 'Opening signaling room...'
              : senderPeers.length > 0
                ? `${senderPeers.length} peer${senderPeers.length === 1 ? '' : 's'} linked in room`
                : 'Waiting for receiver(s) to connect...'}
          </div>
        </div>
      )}

      {/* Connected Receiver Peers & Radial + Dual Progress */}
      {senderPeers.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="divider">Connected Peers ({senderPeers.length})</div>
          {senderPeers.map((peer) => {
            const p = peer.progress;
            const filePct = p && p.fileSize > 0 ? Math.min(100, Math.round((p.fileBytes / p.fileSize) * 100)) : 0;
            const batchPct = p && p.totalSize > 0 ? Math.min(100, Math.round((p.totalBytes / p.totalSize) * 100)) : 0;
            const isBusy = peer.state === 'transferring' || peer.state === 'paused';

            return (
              <div key={peer.peerId} className="peer-card">
                <div className="peer-card-head">
                  <div className="peer-name">
                    <span>{peer.nickname}</span>
                    <span className="badge badge-neutral" style={{ textTransform: 'capitalize' }}>
                      {peer.state.replace('-', ' ')}
                    </span>
                  </div>
                  <span className={`badge ${peer.e2eeActive ? 'badge-success' : 'badge-neutral'} mono`}>
                    <Lock size={11} /> {peer.safetyCode}
                  </span>
                </div>

                {p && (
                  <div className="peer-progress-wrap">
                    <RadialProgress
                      percent={p.totalFiles > 1 ? batchPct : filePct}
                      tone={peer.state === 'completed' ? 'success' : 'primary'}
                    />
                    <div className="progress-stack">
                      <div>
                        <div className="progress-label-row tabular">
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '76%' }}>
                            File {p.fileIndex + 1}/{p.totalFiles}: {p.fileName}
                          </span>
                          <strong>{filePct}%</strong>
                        </div>
                        <div className="progress-track">
                          <div className="progress-fill" style={{ width: `${filePct}%` }} />
                        </div>
                      </div>

                      {p.totalFiles > 1 && (
                        <div>
                          <div className="progress-label-row tabular">
                            <span>Overall Batch</span>
                            <strong>{batchPct}%</strong>
                          </div>
                          <div className="progress-track batch">
                            <div className="progress-fill secondary" style={{ width: `${batchPct}%` }} />
                          </div>
                        </div>
                      )}

                      <div className="progress-stats-row tabular">
                        <span>{formatBytes(p.speed)}/s</span>
                        <span>
                          {formatBytes(p.totalBytes)} / {formatBytes(p.totalSize)}
                        </span>
                        <span>{peer.state === 'completed' ? 'Done' : `${formatTime(p.eta)} left`}</span>
                        {p.savedBytes > 0 && (
                          <span style={{ color: 'var(--success)' }}>-{formatBytes(p.savedBytes)}</span>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div className="btn-row">
                  {isBusy && (
                    <>
                      <button
                        type="button"
                        className="btn btn-warning btn-sm"
                        onClick={() => onTogglePause(peer.peerId)}
                      >
                        {peer.state === 'paused' ? <Play size={14} /> : <Pause size={14} />}
                        {peer.state === 'paused' ? 'Resume' : 'Pause'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => onCancelPeer(peer.peerId)}
                      >
                        Cancel
                      </button>
                    </>
                  )}
                  {!isBusy && queue.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onSendQueueToPeer(peer.peerId)}
                    >
                      <Send size={14} /> Send Queue ({queue.length})
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onDisconnectPeer(peer.peerId)}
                  >
                    Disconnect
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
