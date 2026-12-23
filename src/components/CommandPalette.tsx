import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Command,
  Copy,
  Download,
  History,
  Lock,
  MessageSquare,
  Moon,
  QrCode,
  Radio,
  Search,
  Send,
  Settings,
  Sun,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { TabId, ThemeMode } from '../types.ts';

interface CommandAction {
  id: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  theme: ThemeMode;
  e2ee: boolean;
  compression: boolean;
  senderPin: string | null;
  hasQueue: boolean;
  onClose: () => void;
  onNavigate: (tab: TabId) => void;
  onToggleTheme: () => void;
  onToggleE2ee: () => void;
  onToggleCompression: () => void;
  onStartRoom: () => void;
  onCopyPin: () => void;
  onClearQueue: () => void;
  onOpenScanner: () => void;
  onOpenOfflinePairing: () => void;
}

export function CommandPalette({
  open,
  theme,
  e2ee,
  compression,
  senderPin,
  hasQueue,
  onClose,
  onNavigate,
  onToggleTheme,
  onToggleE2ee,
  onToggleCompression,
  onStartRoom,
  onCopyPin,
  onClearQueue,
  onOpenScanner,
  onOpenOfflinePairing,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const actions = useMemo<CommandAction[]>(() => {
    const list: CommandAction[] = [
      { id: 'nav-send', label: 'Go to Send', hint: 'Files & folders', icon: <Send size={15} />, run: () => onNavigate('send') },
      { id: 'nav-receive', label: 'Go to Receive', hint: 'PIN & ZIP batch', icon: <Download size={15} />, run: () => onNavigate('receive') },
      { id: 'nav-chat', label: 'Go to Chat & Clipboard', hint: 'Encrypted notes', icon: <MessageSquare size={15} />, run: () => onNavigate('chat') },
      { id: 'nav-hotspot', label: 'Go to Hotspot Hub', hint: 'Local server & QR', icon: <Wifi size={15} />, run: () => onNavigate('hotspot') },
      { id: 'nav-history', label: 'Go to History', hint: 'Telemetry & logs', icon: <History size={15} />, run: () => onNavigate('history') },
      { id: 'nav-settings', label: 'Go to Settings', hint: 'ICE / Security', icon: <Settings size={15} />, run: () => onNavigate('settings') },
      { id: 'act-room', label: 'Start Room / Generate PIN', hint: 'Chat or file host', icon: <Radio size={15} />, run: onStartRoom },
      { id: 'act-scan', label: 'Scan QR Code', hint: 'Camera scanner', icon: <QrCode size={15} />, run: onOpenScanner },
      { id: 'act-offline', label: 'Open Zero-Internet QR Pairing', hint: 'Serverless SDP', icon: <WifiOff size={15} />, run: onOpenOfflinePairing },
      { id: 'act-theme', label: `Switch to ${theme === 'dark' ? 'Frost Light' : 'Obsidian Dark'} Theme`, icon: theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />, run: onToggleTheme },
      { id: 'act-e2ee', label: `${e2ee ? 'Disable' : 'Enable'} AES-256-GCM E2EE`, icon: <Lock size={15} />, run: onToggleE2ee },
      { id: 'act-comp', label: `${compression ? 'Disable' : 'Enable'} gzip Stream Compression`, icon: <Command size={15} />, run: onToggleCompression },
    ];
    if (senderPin) {
      list.unshift({ id: 'act-copy-pin', label: `Copy Active PIN (${senderPin})`, icon: <Copy size={15} />, run: onCopyPin });
    }
    if (hasQueue) {
      list.push({ id: 'act-clear-q', label: 'Clear Send Queue', icon: <Trash2 size={15} />, run: onClearQueue });
    }
    return list;
  }, [theme, e2ee, compression, senderPin, hasQueue, onNavigate, onStartRoom, onOpenScanner, onOpenOfflinePairing, onToggleTheme, onToggleE2ee, onToggleCompression, onCopyPin, onClearQueue]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) => a.label.toLowerCase().includes(q) || (a.hint || '').toLowerCase().includes(q)
    );
  }, [actions, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!open) return null;

  const exec = (action: CommandAction | undefined) => {
    if (!action) return;
    onClose();
    action.run();
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Command palette" onClick={onClose}>
      <div className="cmdk-card" onClick={(e) => e.stopPropagation()}>
        <div className="cmdk-input-row">
          <Search size={17} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            className="cmdk-input"
            placeholder="Jump to view or run action..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                exec(filtered[activeIdx]);
              }
            }}
          />
          <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={onClose} aria-label="Close commands">
            <X size={15} />
          </button>
        </div>

        <div className="cmdk-list">
          {filtered.length === 0 ? (
            <div className="chat-empty" style={{ padding: 24 }}>No matching commands.</div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                className={`cmdk-item ${idx === activeIdx ? 'active' : ''}`}
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => exec(item)}
              >
                <span className="cmdk-item-left">
                  <span className="cmdk-icon">{item.icon}</span>
                  <span>{item.label}</span>
                </span>
                {item.hint && <span className="cmdk-hint">{item.hint}</span>}
              </button>
            ))
          )}
        </div>

        <div className="cmdk-footer">
          <span>↑↓ Navigate</span>
          <span>↵ Execute</span>
          <span>Esc Close</span>
        </div>
      </div>
    </div>
  );
}
