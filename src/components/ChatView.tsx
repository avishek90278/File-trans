import { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Download,
  ImagePlus,
  Lock,
  QrCode,
  Radio,
  Send,
  Trash2,
} from 'lucide-react';
import type { ChatMessage, ConnectedPeerInfo, PreviewTarget } from '../types.ts';
import { splitTextWithUrls } from '../utils/format.ts';

interface ChatViewProps {
  initialDraft?: string;
  messages: ChatMessage[];
  peers: ConnectedPeerInfo[];
  senderPin: string | null;
  onStartRoom: () => void;
  onConnectByPin: (pin: string) => void;
  onOpenScanner: () => void;
  onSendText: (text: string) => Promise<boolean>;
  onSendImage: (file: File) => Promise<boolean>;
  onClearMessages: () => void;
  onCopy: (text: string, label: string) => void;
  onPreview: (target: PreviewTarget) => void;
}

export function ChatView({
  initialDraft = '',
  messages,
  peers,
  senderPin,
  onStartRoom,
  onConnectByPin,
  onOpenScanner,
  onSendText,
  onSendImage,
  onClearMessages,
  onCopy,
  onPreview,
}: ChatViewProps) {
  const [draft, setDraft] = useState(initialDraft);
  const [joinPin, setJoinPin] = useState('');
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialDraft) setDraft(initialDraft);
  }, [initialDraft]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async () => {
    if (!draft.trim()) return;
    const ok = await onSendText(draft);
    if (ok) setDraft('');
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((i) => i.type.startsWith('image/'));
    if (imgItem) {
      const file = imgItem.getAsFile();
      if (file) {
        e.preventDefault();
        void onSendImage(file);
      }
    }
  };

  const openChatImage = async (msg: ChatMessage) => {
    if (!msg.imageDataUrl) return;
    const res = await fetch(msg.imageDataUrl);
    const blob = await res.blob();
    onPreview({
      index: 0,
      items: [
        {
          name: msg.imageName || 'shared-image.png',
          size: blob.size,
          type: msg.imageMime || blob.type,
          fileOrBlob: blob,
        },
      ],
    });
  };

  const hasPeers = peers.length > 0;

  return (
    <section className="card" aria-label="P2P Chat and Clipboard">
      <div className="section-header">
        <div>
          <div className="section-title">P2P Chat &amp; Clipboard</div>
          <div className="section-sub">
            Two-way encrypted snippets, links, and pasted screenshots ({peers.length} connected)
          </div>
        </div>
        {messages.length > 0 && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClearMessages}>
            <Trash2 size={13} /> Clear
          </button>
        )}
      </div>

      {/* Standalone Quick Pairing when no peer is connected */}
      {!hasPeers && (
        <div className="sub-panel">
          <div className="field-label">Quick Pair for Chat (no file needed)</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-sm" onClick={onStartRoom}>
              <Radio size={14} />
              {senderPin ? `Room PIN: ${senderPin}` : 'Create Chat PIN'}
            </button>
            <input
              type="text"
              inputMode="numeric"
              maxLength={5}
              className="input mono tabular"
              style={{ width: 112, textAlign: 'center', fontWeight: 700, letterSpacing: '0.16em' }}
              placeholder="PIN"
              value={joinPin}
              onChange={(e) => setJoinPin(e.target.value.replace(/\D/g, '').slice(0, 5))}
              aria-label="Join chat by PIN"
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={joinPin.length !== 5}
              onClick={() => onConnectByPin(joinPin)}
            >
              Join
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenScanner} aria-label="Scan QR to chat">
              <QrCode size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Message Thread */}
      <div className="chat-thread" aria-live="polite">
        {messages.length === 0 ? (
          <div className="chat-empty">
            No messages yet. Type a link, paste a screenshot with <strong>Ctrl+V</strong>, or send notes directly over WebRTC.
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className={`chat-bubble ${msg.direction === 'sent' ? 'sent' : ''}`}>
              <div className="chat-meta">
                <strong style={{ color: 'var(--text-secondary)' }}>{msg.senderName}</strong>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {msg.encrypted && <Lock size={10} style={{ color: 'var(--success)' }} />}
                  {msg.timestamp}
                </span>
              </div>

              {msg.text && (
                <div className="chat-text">
                  {splitTextWithUrls(msg.text).map((part, idx) =>
                    part.type === 'url' ? (
                      <a
                        key={idx}
                        href={part.value}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="chat-link"
                      >
                        {part.value}
                      </a>
                    ) : (
                      <span key={idx}>{part.value}</span>
                    )
                  )}
                </div>
              )}

              {msg.imageDataUrl && (
                <img
                  src={msg.imageDataUrl}
                  alt={msg.imageName || 'Shared image'}
                  className="chat-image"
                  onClick={() => void openChatImage(msg)}
                />
              )}

              <div className="chat-actions">
                {msg.text && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ padding: '3px 8px', fontSize: '0.7rem' }}
                    onClick={() => onCopy(msg.text!, 'Message')}
                  >
                    <Copy size={11} /> Copy
                  </button>
                )}
                {msg.imageDataUrl && (
                  <a
                    href={msg.imageDataUrl}
                    download={msg.imageName || 'airshare-image.png'}
                    className="btn btn-secondary btn-sm"
                    style={{ padding: '3px 8px', fontSize: '0.7rem' }}
                  >
                    <Download size={11} /> Save
                  </a>
                )}
              </div>
            </div>
          ))
        )}
        <div ref={threadEndRef} />
      </div>

      {/* Composer */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void onSendImage(file);
          e.target.value = '';
        }}
      />

      <textarea
        className="textarea"
        placeholder="Type text, paste a URL, or press Ctrl+V to paste a screenshot..."
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onPaste={handlePaste}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void handleSend();
          }
        }}
      />

      <div className="btn-row">
        <button type="button" className="btn btn-secondary" onClick={() => imageInputRef.current?.click()}>
          <ImagePlus size={16} /> Attach / Paste Image
        </button>
        <button type="button" className="btn" disabled={!draft.trim()} onClick={() => void handleSend()}>
          <Send size={16} /> Send Message
        </button>
      </div>
    </section>
  );
}
