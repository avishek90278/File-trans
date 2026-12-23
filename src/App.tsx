import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpFromLine,
  Download,
  ExternalLink,
  Globe,
  History,
  MessageSquare,
  Moon,
  Send,
  Settings,
  Sun,
  Wifi,
  X,
} from 'lucide-react';
import { useAirShare } from './hooks/useAirShare.ts';
import type { PreviewTarget, TabId } from './types.ts';
import { isOfflineSdpPayload } from './utils/sdp.ts';
import { isValidHttpUrl } from './utils/format.ts';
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

export default function App() {
  const air = useAirShare();
  const [activeTab, setActiveTab] = useState<TabId>('send');
  const [deepLinkPin, setDeepLinkPin] = useState('');
  const [sharedDraft, setSharedDraft] = useState('');
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [offlineModalOpen, setOfflineModalOpen] = useState(false);
  const [offlineInitRole, setOfflineInitRole] = useState<'sender' | 'receiver'>('sender');
  const [offlineInitOffer, setOfflineInitOffer] = useState('');
  const [pendingExternalUrl, setPendingExternalUrl] = useState<string | null>(null);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const customScannerHandlerRef = useRef<((text: string) => void) | null>(null);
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

  // Handle ?pin=, ?shared=1, and ?share_text= on initial load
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

      // 1. Offline serverless SDP Offer/Answer payload
      if (isOfflineSdpPayload(trimmed)) {
        setOfflineInitRole('receiver');
        setOfflineInitOffer(trimmed);
        setOfflineModalOpen(true);
        air.showToast('Offline Offer QR detected!');
        return;
      }

      // 2. URL (deep-link ?pin= OR Hotspot local server address)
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

      // 3. Bare 5-digit PIN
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

  const statusText = air.localServerInfo.available
    ? 'Local Hotspot Server'
    : air.isOnline
      ? 'Ready'
      : 'Offline Hotspot';

  const tabs: Array<{ id: TabId; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'send', label: 'Send', icon: <Send size={17} />, badge: air.queue.length || undefined },
    { id: 'receive', label: 'Receive', icon: <Download size={17} />, badge: air.receivedFiles.length || undefined },
    { id: 'chat', label: 'Chat', icon: <MessageSquare size={17} />, badge: air.messages.length || undefined },
    { id: 'hotspot', label: 'Hotspot', icon: <Wifi size={17} /> },
    { id: 'history', label: 'History', icon: <History size={17} /> },
    { id: 'settings', label: 'Settings', icon: <Settings size={17} /> },
  ];

  return (
    <div className="app-shell">
      {/* PWA Install Banner */}
      {deferredInstallPrompt && (
        <div className="pwa-banner">
          <div className="pwa-banner-info">
            <Download size={20} style={{ color: 'var(--primary)' }} />
            <div>
              <div className="pwa-banner-title">Install AirShare App</div>
              <div className="pwa-banner-sub">Works offline on your home screen with zero CDNs</div>
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => void promptPwaInstall()}>
            Install
          </button>
        </div>
      )}

      {/* Header */}
      <header className="app-header">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <ArrowUpFromLine size={20} />
          </div>
          <div style={{ minWidth: 0 }}>
            <h1 className="brand-title">AirShare P2P</h1>
            <div className="brand-sub">{air.settings.nickname} &bull; Direct WebRTC</div>
          </div>
        </div>
        <div className="header-actions">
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

      {/* Navigation Tabs */}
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

      {/* Active Scanned Hotspot URL Prompt */}
      {pendingExternalUrl && (
        <div className="sub-panel" style={{ borderColor: 'var(--primary)' }}>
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

      {/* Main View */}
      <main>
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

      {/* Footer (preserving original author credit & links) */}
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
          <a
            href="https://www.facebook.com/2visarkar"
            target="_blank"
            rel="noopener noreferrer"
            className="social-link"
            title="Facebook Profile"
          >
            Facebook
          </a>
          <a
            href="https://www.instagram.com/avisheksarkar218?igsh=NHEzZ2J5bm5lMzVu"
            target="_blank"
            rel="noopener noreferrer"
            className="social-link"
            title="Instagram Profile"
          >
            Instagram
          </a>
          <a
            href="https://avishek-sarker.web.app/"
            target="_blank"
            rel="noopener noreferrer"
            className="social-link"
            title="Portfolio Website"
          >
            <Globe size={14} /> Portfolio
          </a>
        </div>
      </footer>

      {/* Modals */}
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

      {/* Toast */}
      {air.toastMessage && (
        <div className="toast" role="status" aria-live="polite">
          {air.toastMessage}
        </div>
      )}
    </div>
  );
}
