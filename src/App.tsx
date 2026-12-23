import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpFromLine,
  Download,
  ExternalLink,
  Globe,
  History,
  MessageSquare,
  Moon,
  Search,
  Send,
  Settings,
  Sun,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import { useAirShare } from './hooks/useAirShare.ts';
import type { PreviewTarget, TabId } from './types.ts';
import { isOfflineSdpPayload } from './utils/sdp.ts';
import { extractDroppedFiles, isValidHttpUrl } from './utils/format.ts';
import { SendView } from './components/SendView.tsx';
import { ReceiveView } from './components/ReceiveView.tsx';
import { ChatView } from './components/ChatView.tsx';
import { HotspotView } from './components/HotspotView.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { PreviewModal } from './components/PreviewModal.tsx';
import { QrScannerModal } from './components/QrScannerModal.tsx';
import { SecurityModal } from './components/SecurityModal.tsx';
import { OfflineSdpModal } from './components/OfflineSdpModal.tsx';
import { RadarOrb } from './components/RadarOrb.tsx';
import { ThroughputWave } from './components/ThroughputWave.tsx';
import { CommandPalette } from './components/CommandPalette.tsx';

export default function App() {
  const air = useAirShare();
  const [activeTab, setActiveTab] = useState<TabId>('send');
  const [deepLinkPin, setDeepLinkPin] = useState('');
  const [sharedDraft, setSharedDraft] = useState('');
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [globalDragging, setGlobalDragging] = useState(false);
  const [offlineModalOpen, setOfflineModalOpen] = useState(false);
  const [offlineInitRole, setOfflineInitRole] = useState<'sender' | 'receiver'>('sender');
  const [offlineInitOffer, setOfflineInitOffer] = useState('');
  const [pendingExternalUrl, setPendingExternalUrl] = useState<string | null>(null);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const customScannerHandlerRef = useRef<((text: string) => void) | null>(null);
  const dragDepthRef = useRef(0);
  const initRanRef = useRef(false);

  // Register Service Worker & PWA Install Prompt
  useEffect(() => {
    if ('serviceWorker' in navigator && import.meta.env.PROD) {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('ServiceWorker registration warning:', err);
      });
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  // Global Cmd+K / Ctrl+K Command Palette shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdkOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Global Drag-Anywhere Drop Portal
  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepthRef.current += 1;
      setGlobalDragging(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setGlobalDragging(false);
    };
    const onDrop = async (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setGlobalDragging(false);
      if (e.dataTransfer) {
        const items = await extractDroppedFiles(e.dataTransfer);
        if (items.length > 0) {
          air.addQueuedFiles(items);
          setActiveTab('send');
        }
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [air]);

  // Handle ?pin= and ?shared=1 on initial load
  useEffect(() => {
    if (initRanRef.current) return;
    initRanRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const pinParam = params.get('pin');
    if (pinParam && /^\d{5}$/.test(pinParam)) {
      setActiveTab('receive');
      setDeepLinkPin(pinParam);
      air.showToast(`Auto-connecting to PIN ${pinParam}...`);
      window.setTimeout(() => air.connectByPin(pinParam), 350);
    }

    if (params.get('shared') === '1') {
      void air.consumePendingShare().then((res) => {
        if (res.kind === 'files') {
          setActiveTab('send');
          air.showToast('Shared files loaded into Send queue!');
        } else if (res.kind === 'text' && res.text) {
          setActiveTab('chat');
          setSharedDraft(res.text);
          air.showToast('Shared text ready to send!');
        }
      });
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [air]);

  const promptPwaInstall = async () => {
    if (!deferredInstallPrompt) return;
    await deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    setDeferredInstallPrompt(null);
  };

  const copyToClipboard = useCallback(
    (text: string, label: string) => {
      if (!navigator.clipboard) {
        air.showToast(`Could not copy ${label}`);
        return;
      }
      navigator.clipboard
        .writeText(text)
        .then(() => air.showToast(`${label} copied to clipboard!`))
        .catch(() => air.showToast(`Could not copy ${label}`));
    },
    [air]
  );

  const shareDeepLink = useCallback(
    (pin: string) => {
      const deepLink = `${window.location.origin}${window.location.pathname}?pin=${pin}`;
      if (navigator.share) {
        navigator
          .share({
            title: 'AirShare P2P File Transfer',
            text: `Connect to ${air.settings.nickname} using PIN: ${pin}`,
            url: deepLink,
          })
          .catch(() => {});
      } else {
        copyToClipboard(deepLink, 'Share link');
      }
    },
    [air.settings.nickname, copyToClipboard]
  );

  const openScanner = useCallback((customHandler?: (decoded: string) => void) => {
    customScannerHandlerRef.current = customHandler || null;
    setScannerOpen(true);
  }, []);

  const handleScannedQr = useCallback(
    (decodedText: string) => {
      setScannerOpen(false);
      const custom = customScannerHandlerRef.current;
      customScannerHandlerRef.current = null;
      if (custom) {
        custom(decodedText);
        return;
      }

      const trimmed = decodedText.trim();
      if (isOfflineSdpPayload(trimmed)) {
        setOfflineInitRole('receiver');
        setOfflineInitOffer(trimmed);
        setOfflineModalOpen(true);
        air.showToast('Offline Offer QR detected!');
        return;
      }

      if (isValidHttpUrl(trimmed)) {
        try {
          const parsed = new URL(trimmed);
          const urlPin = parsed.searchParams.get('pin');
          if (urlPin && /^\d{5}$/.test(urlPin)) {
            setActiveTab('receive');
            setDeepLinkPin(urlPin);
            air.connectByPin(urlPin);
            return;
          }
          setPendingExternalUrl(trimmed);
          return;
        } catch {
          // Fall through
        }
      }

      if (/^\d{5}$/.test(trimmed)) {
        setActiveTab('receive');
        setDeepLinkPin(trimmed);
        air.connectByPin(trimmed);
        return;
      }

      air.showToast('Unrecognized QR code');
    },
    [air]
  );

  const openOfflineModal = (role: 'sender' | 'receiver' = 'sender') => {
    setOfflineInitRole(role);
    setOfflineInitOffer('');
    setOfflineModalOpen(true);
  };

  const joinNearbyPin = (pin: string) => {
    setActiveTab('receive');
    setDeepLinkPin(pin);
    air.connectByPin(pin);
  };

  const statusText = air.localServerInfo.available
    ? 'Local Mesh'
    : air.isOnline
      ? 'Ready'
      : 'Offline';

  const transportLabel =
    air.activeTransport === 'local-ws'
      ? 'LOCAL WS'
      : air.activeTransport === 'offline-sdp'
        ? 'OFFLINE SDP'
        : 'PEERJS';

  const tabs: Array<{ id: TabId; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'send', label: 'Send', icon: <Send size={16} />, badge: air.queue.length || undefined },
    { id: 'receive', label: 'Receive', icon: <Download size={16} />, badge: air.receivedFiles.length || undefined },
    { id: 'chat', label: 'Chat', icon: <MessageSquare size={16} />, badge: air.messages.length || undefined },
    { id: 'hotspot', label: 'Hotspot', icon: <Wifi size={16} /> },
    { id: 'history', label: 'History', icon: <History size={16} /> },
    { id: 'settings', label: 'Settings', icon: <Settings size={16} /> },
  ];

  return (
    <>
      {/* Living Atmospheric Backdrop */}
      <div className="ambient-field" aria-hidden="true">
        <div className="ambient-orb one" />
        <div className="ambient-orb two" />
      </div>

      {/* Full-Window Drag-Anywhere Portal */}
      {globalDragging && (
        <div className="global-drop-overlay" aria-hidden="true">
          <div className="portal-orb">
            <Upload size={28} />
          </div>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.4rem', fontWeight: 700 }}>
            Drop anywhere to beam via AirShare
          </div>
          <div style={{ fontSize: '0.86rem', opacity: 0.78 }}>
            Files &amp; folders will be queued with AES-256-GCM encryption
          </div>
        </div>
      )}

      <div className="app-shell">
        {deferredInstallPrompt && (
          <div className="pwa-banner">
            <div className="pwa-banner-info">
              <Download size={20} style={{ color: 'var(--accent)' }} />
              <div>
                <div className="pwa-banner-title">Install AirShare App</div>
                <div className="pwa-banner-sub">100% offline PWA — self-hosted fonts &amp; libraries</div>
              </div>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => void promptPwaInstall()}>
              Install
            </button>
          </div>
        )}

        {/* Glass Header */}
        <header className="app-header">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <ArrowUpFromLine size={20} />
            </div>
            <div style={{ minWidth: 0 }}>
              <h1 className="brand-title">
                AirShare <span className="brand-ver">2.0</span>
              </h1>
              <div className="brand-sub">{air.settings.nickname} &bull; Encrypted WebRTC Mesh</div>
            </div>
          </div>

          <div className="header-actions">
            <button
              type="button"
              className="cmdk-trigger"
              onClick={() => setCmdkOpen(true)}
              aria-label="Open command palette"
            >
              <Search size={14} />
              <span className="cmdk-label">Actions</span>
              <span className="kbd-pill">Ctrl K</span>
            </button>
            <div className={`status-chip ${!air.isOnline && !air.localServerInfo.available ? 'offline' : ''}`}>
              <span className="status-dot" />
              <span className="status-text-long">{statusText}</span>
            </div>
            <button
              type="button"
              className="icon-btn"
              aria-label={`Switch to ${air.settings.theme === 'dark' ? 'light' : 'dark'} theme`}
              onClick={() => air.updateSettings('theme', air.settings.theme === 'dark' ? 'light' : 'dark')}
            >
              {air.settings.theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          </div>
        </header>

        {/* Floating Segmented Glass Navigation Dock */}
        <nav className="tabs-nav" aria-label="Main navigation">
          {tabs.map((t) => (
            <button
              key={t.id}
              id={`tab-${t.id}`}
              type="button"
              className={`tab-btn ${activeTab === t.id ? 'active' : ''}`}
              onClick={() => setActiveTab(t.id)}
            >
              {t.icon}
              <span>{t.label}</span>
              {t.badge && <span className="tab-badge tabular">{t.badge}</span>}
            </button>
          ))}
        </nav>

        {/* Scanned External Hotspot URL Banner */}
        {pendingExternalUrl && (
          <div className="sub-panel" style={{ borderColor: 'var(--accent)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.86rem', fontWeight: 700 }}>Open scanned Hotspot server?</div>
                <div className="mono section-sub" style={{ wordBreak: 'break-all' }}>{pendingExternalUrl}</div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <a className="btn btn-sm" href={pendingExternalUrl}>
                  <ExternalLink size={14} /> Open
                </a>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 30, height: 30 }}
                  onClick={() => setPendingExternalUrl(null)}
                  aria-label="Dismiss URL prompt"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Adaptive 2027 Spatial Bento Workspace */}
        <div className="workspace-grid">
          <main className="stage-column">
            {activeTab === 'send' && (
              <SendView
                queue={air.queue}
                settings={air.settings}
                activeTransport={air.activeTransport}
                senderPin={air.senderPin}
                roomStatus={air.roomStatus}
                roomError={air.roomError}
                peers={air.peers}
                onAddFiles={air.addFiles}
                onAddQueuedFiles={air.addQueuedFiles}
                onRemoveFile={air.removeFile}
                onClearQueue={air.clearQueue}
                onStartRoom={air.startHostRoom}
                onStopRoom={air.stopHostRoom}
                onSwitchToPeerJs={() => {
                  air.updateSettings('transportMode', 'peerjs');
                  window.setTimeout(() => air.startHostRoom(), 80);
                }}
                onUpdateSetting={air.updateSettings}
                onTogglePause={air.togglePausePeer}
                onCancelPeer={air.cancelPeer}
                onDisconnectPeer={air.disconnectPeer}
                onSendQueueToPeer={air.acceptRequest}
                onPreview={setPreviewTarget}
                onCopy={copyToClipboard}
                onShareLink={shareDeepLink}
                onOpenOfflinePairing={() => openOfflineModal('sender')}
                onGoHotspot={() => setActiveTab('hotspot')}
              />
            )}

            {activeTab === 'send' && air.queue.length === 0 && !air.senderPin && (
              <div className="capability-strip" aria-label="Highlights">
                <div className="capability-tile">
                  <div className="capability-title">Direct LAN Speed</div>
                  <div className="capability-desc">WebRTC DataChannel with adaptive backpressure &amp; zero cloud relay</div>
                </div>
                <div className="capability-tile">
                  <div className="capability-title">True Zero-Internet</div>
                  <div className="capability-desc">Serverless QR SDP pairing or bundled local hotspot WebSocket hub</div>
                </div>
                <div className="capability-tile">
                  <div className="capability-title">Verified &amp; Resumable</div>
                  <div className="capability-desc">AES-256-GCM chunks, gzip streams, SHA-256 checks &amp; ZIP batches</div>
                </div>
              </div>
            )}

            {activeTab === 'receive' && (
              <ReceiveView
                initialPin={deepLinkPin}
                peers={air.peers}
                receivedFiles={air.receivedFiles}
                resumableFiles={air.resumableFiles}
                lastSenderPin={air.lastSenderPin}
                saveDirectoryName={air.saveDirectoryName}
                supportsDirectoryPicker={air.supportsDirectoryPicker}
                onConnectByPin={air.connectByPin}
                onOpenScanner={() => openScanner()}
                onOpenOfflinePairing={() => openOfflineModal('receiver')}
                onPickSaveDirectory={air.pickSaveDirectory}
                onClearSaveDirectory={air.clearSaveDirectory}
                onCancelPeer={air.cancelPeer}
                onDisconnectPeer={air.disconnectPeer}
                onDownloadFile={air.downloadReceivedFile}
                onDownloadAllZip={air.downloadAllAsZip}
                onClearReceived={air.clearReceivedFiles}
                onPreview={setPreviewTarget}
              />
            )}

            {activeTab === 'chat' && (
              <ChatView
                initialDraft={sharedDraft}
                messages={air.messages}
                peers={air.peers}
                senderPin={air.senderPin}
                onStartRoom={air.startHostRoom}
                onConnectByPin={(pin) => air.connectByPin(pin)}
                onOpenScanner={() => openScanner()}
                onSendText={air.sendChatText}
                onSendImage={air.sendChatImage}
                onClearMessages={air.clearMessages}
                onCopy={copyToClipboard}
                onPreview={setPreviewTarget}
              />
            )}

            {activeTab === 'hotspot' && (
              <HotspotView
                localServerInfo={air.localServerInfo}
                canInstallPwa={!!deferredInstallPrompt}
                onInstallPwa={() => void promptPwaInstall()}
                onOpenScanner={() => openScanner()}
                onOpenOfflinePairing={() => openOfflineModal('sender')}
                onCopy={copyToClipboard}
              />
            )}

            {activeTab === 'history' && (
              <HistoryView
                history={air.history}
                analytics={air.analytics}
                onClear={air.clearHistory}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                settings={air.settings}
                localServerAvailable={air.localServerInfo.available}
                onUpdateSetting={air.updateSettings}
                onResetIceServers={air.resetIceServers}
                onNotify={air.showToast}
              />
            )}
          </main>

          {/* Right Spatial Telemetry Rail */}
          <aside className="telemetry-rail" aria-label="Spatial radar and live telemetry">
            <RadarOrb
              nickname={air.settings.nickname}
              senderPin={air.senderPin}
              peers={air.peers}
              nearbyPeers={air.nearbyPeers}
              activeTransport={air.activeTransport}
              localServerAvailable={air.localServerInfo.available}
              onJoinNearbyPin={joinNearbyPin}
              onOpenOfflinePairing={() => openOfflineModal('sender')}
            />
            <ThroughputWave
              speedHistory={air.speedHistory}
              activeSpeed={air.activeSpeed}
              peakSpeed={air.analytics.peakSpeed}
              e2eeEnabled={air.settings.e2ee}
              compressionEnabled={air.settings.compression}
              transportLabel={transportLabel}
            />
          </aside>
        </div>

        {/* Footer */}
        <footer className="app-footer">
          <div className="footer-love">
            Love from{' '}
            <a
              href="https://avishek-sarker.web.app/"
              target="_blank"
              rel="noopener noreferrer"
              className="author-link"
            >
              Avishek Sarkar
            </a>{' '}
            &hearts;
          </div>
          <div className="footer-links">
            <a href="https://www.facebook.com/2visarkar" target="_blank" rel="noopener noreferrer" className="social-link" title="Facebook Profile">
              Facebook
            </a>
            <a href="https://www.instagram.com/avisheksarkar218?igsh=NHEzZ2J5bm5lMzVu" target="_blank" rel="noopener noreferrer" className="social-link" title="Instagram Profile">
              Instagram
            </a>
            <a href="https://avishek-sarker.web.app/" target="_blank" rel="noopener noreferrer" className="social-link" title="Portfolio Website">
              <Globe size={13} /> Portfolio
            </a>
          </div>
        </footer>
      </div>

      {/* Modals */}
      <CommandPalette
        open={cmdkOpen}
        theme={air.settings.theme}
        e2ee={air.settings.e2ee}
        compression={air.settings.compression}
        senderPin={air.senderPin}
        hasQueue={air.queue.length > 0}
        onClose={() => setCmdkOpen(false)}
        onNavigate={setActiveTab}
        onToggleTheme={() => air.updateSettings('theme', air.settings.theme === 'dark' ? 'light' : 'dark')}
        onToggleE2ee={() => air.updateSettings('e2ee', !air.settings.e2ee)}
        onToggleCompression={() => air.updateSettings('compression', !air.settings.compression)}
        onStartRoom={air.startHostRoom}
        onCopyPin={() => air.senderPin && copyToClipboard(air.senderPin, 'PIN')}
        onClearQueue={air.clearQueue}
        onOpenScanner={() => openScanner()}
        onOpenOfflinePairing={() => openOfflineModal('sender')}
      />

      <SecurityModal
        request={air.pendingRequests[0] || null}
        onAccept={air.acceptRequest}
        onDecline={air.declineRequest}
      />

      <QrScannerModal
        open={scannerOpen}
        onScan={handleScannedQr}
        onClose={() => {
          customScannerHandlerRef.current = null;
          setScannerOpen(false);
        }}
      />

      <PreviewModal
        target={previewTarget}
        onIndexChange={(idx) =>
          setPreviewTarget((prev) => (prev ? { ...prev, index: idx } : null))
        }
        onClose={() => setPreviewTarget(null)}
      />

      <OfflineSdpModal
        open={offlineModalOpen}
        state={air.offlineSdp}
        initialRole={offlineInitRole}
        initialOffer={offlineInitOffer}
        onStartSender={air.startOfflineSender}
        onAcceptOffer={air.acceptOfflineOfferText}
        onApplyAnswer={air.applyOfflineAnswerText}
        onReset={air.resetOfflineSdp}
        onOpenScanner={(cb) => openScanner(cb)}
        onCopy={copyToClipboard}
        onClose={() => setOfflineModalOpen(false)}
      />

      {air.toastMessage && (
        <div className="toast" role="status" aria-live="polite">
          {air.toastMessage}
        </div>
      )}
    </>
  );
}
