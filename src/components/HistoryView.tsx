import { useState } from 'react';
import { ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import type { HistoryEntry, TransferAnalytics } from '../types.ts';
import { formatBytes } from '../utils/format.ts';

interface HistoryViewProps {
  history: HistoryEntry[];
  analytics: TransferAnalytics;
  onClear: () => void;
}

export function HistoryView({ history, analytics, onClear }: HistoryViewProps) {
  const [filter, setFilter] = useState<'all' | 'sent' | 'received'>('all');

  const filtered = filter === 'all' ? history : history.filter((h) => h.direction === filter);

  return (
    <section className="card" aria-label="Transfer History and Analytics">
      <div className="section-header">
        <div>
          <div className="section-title">Transfer Analytics &amp; History</div>
          <div className="section-sub">Local stats recorded across sent &amp; received files</div>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClear} disabled={history.length === 0 && analytics.filesCount === 0}>
          <Trash2 size={13} /> Clear Log
        </button>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-value">{formatBytes(analytics.totalBytes)}</div>
          <div className="stat-label">Total Shared</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{formatBytes(analytics.peakSpeed)}/s</div>
          <div className="stat-label">Peak Speed</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{formatBytes(analytics.totalSavedBytes)}</div>
          <div className="stat-label">Saved (gzip)</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{analytics.filesCount}</div>
          <div className="stat-label">Transfers</div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 6 }}>
        {(['all', 'sent', 'received'] as const).map((key) => (
          <button
            key={key}
            type="button"
            className={`btn btn-sm ${filter === key ? '' : 'btn-secondary'}`}
            style={{ textTransform: 'capitalize' }}
            onClick={() => setFilter(key)}
          >
            {key}
          </button>
        ))}
      </div>

      <div className="file-list" style={{ maxHeight: 360 }}>
        {filtered.length === 0 ? (
          <div className="chat-empty">No {filter === 'all' ? '' : `${filter} `}transfers logged yet.</div>
        ) : (
          filtered.map((item) => (
            <div key={item.id} className="file-item">
              <div className="file-meta">
                <div className="file-name" title={item.relativePath || item.filename}>
                  {item.relativePath || item.filename}
                </div>
                <div className="file-sub tabular">
                  <span>{formatBytes(item.size)}</span>
                  <span>&bull; {item.timestamp}</span>
                  {item.speed > 0 && <span>&bull; {formatBytes(item.speed)}/s</span>}
                  {item.peerName && <span>&bull; {item.peerName}</span>}
                  {item.verified === true && (
                    <span className="badge badge-success">
                      <ShieldCheck size={10} /> Verified
                    </span>
                  )}
                  {item.verified === false && (
                    <span className="badge badge-danger">
                      <ShieldAlert size={10} /> Mismatch
                    </span>
                  )}
                  {!!item.compressedSavedBytes && item.compressedSavedBytes > 0 && (
                    <span className="badge badge-primary">-{formatBytes(item.compressedSavedBytes)}</span>
                  )}
                </div>
              </div>
              <span className={`badge ${item.direction === 'sent' ? 'badge-primary' : 'badge-success'}`}>
                {item.direction.toUpperCase()}
              </span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
