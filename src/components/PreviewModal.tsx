import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { PreviewTarget } from '../types.ts';
import { formatBytes, getFileCategory } from '../utils/format.ts';
import { triggerDownload } from '../utils/zip.ts';

interface PreviewModalProps {
  target: PreviewTarget | null;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}

export function PreviewModal({ target, onIndexChange, onClose }: PreviewModalProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);

  const item = target ? target.items[target.index] : null;
  const total = target?.items.length || 0;
  const currentIndex = target?.index || 0;
  const category = item ? getFileCategory(item.type, item.name) : 'other';

  useEffect(() => {
    if (!item) {
      setObjectUrl(null);
      setTextContent(null);
      return;
    }

    const url = URL.createObjectURL(item.fileOrBlob);
    setObjectUrl(url);
    setTextContent(null);

    if (category === 'text') {
      const reader = new FileReader();
      reader.onload = () => {
        const raw = String(reader.result || '');
        setTextContent(raw.length > 20000 ? `${raw.slice(0, 20000)}\n\n... (preview truncated)` : raw);
      };
      reader.readAsText(item.fileOrBlob);
    }

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [item, category]);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && currentIndex > 0) onIndexChange(currentIndex - 1);
      else if (e.key === 'ArrowRight' && currentIndex < total - 1) onIndexChange(currentIndex + 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, currentIndex, total, onIndexChange, onClose]);

  if (!target || !item) return null;

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label={item.name} onClick={onClose}>
      <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <FileText size={18} />
            <span className="modal-title-text">{item.relativePath || item.name}</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close preview">
            <X size={18} />
          </button>
        </div>

        <div className="preview-stage">
          {category === 'image' && objectUrl && <img src={objectUrl} alt={item.name} />}

          {category === 'video' && objectUrl && <video src={objectUrl} controls autoPlay />}

          {category === 'audio' && objectUrl && (
            <div style={{ width: '100%', padding: '20px 10px', textAlign: 'center' }}>
              <div style={{ marginBottom: 14, fontWeight: 600 }}>{item.name}</div>
              <audio src={objectUrl} controls autoPlay style={{ width: '100%' }} />
            </div>
          )}

          {category === 'pdf' && objectUrl && (
            <iframe src={objectUrl} title={item.name} />
          )}

          {category === 'text' && (
            <pre className="preview-pre">{textContent ?? 'Loading preview...'}</pre>
          )}

          {(category === 'archive' || category === 'other') && (
            <div style={{ textAlign: 'center', padding: 24 }}>
              <FileText size={44} style={{ color: 'var(--primary)', marginBottom: 10 }} />
              <div style={{ fontWeight: 600, marginBottom: 4 }}>{item.name}</div>
              <div className="section-sub">
                Inline preview is not available for this format. Save the file to open it locally.
              </div>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div className="section-sub tabular">
            {formatBytes(item.size)}
            {item.verified === true && (
              <span className="badge badge-success" style={{ marginLeft: 8 }}>
                <ShieldCheck size={12} /> SHA-256 Verified
              </span>
            )}
            {item.verified === false && (
              <span className="badge badge-danger" style={{ marginLeft: 8 }}>
                Hash Mismatch
              </span>
            )}
          </div>
          {total > 1 && (
            <span className="badge badge-neutral tabular">
              {currentIndex + 1} / {total}
            </span>
          )}
        </div>

        {total > 1 && (
          <div className="gallery-nav">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={currentIndex <= 0}
              onClick={() => onIndexChange(currentIndex - 1)}
            >
              <ChevronLeft size={16} /> Previous
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={currentIndex >= total - 1}
              onClick={() => onIndexChange(currentIndex + 1)}
            >
              Next <ChevronRight size={16} />
            </button>
          </div>
        )}

        <div className="btn-row">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
          {category === 'pdf' && objectUrl && (
            <a className="btn btn-secondary" href={objectUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={16} /> Open PDF
            </a>
          )}
          <button type="button" className="btn" onClick={() => triggerDownload(item.fileOrBlob, item.name)}>
            <Download size={16} /> Save / Download
          </button>
        </div>
      </div>
    </div>
  );
}
