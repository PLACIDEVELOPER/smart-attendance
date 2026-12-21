import { initials } from '../utils/format.js';

export function Card({ title, subtitle, actions, children, flush, className = '' }) {
  return (
    <div className={`card ${className}`}>
      {(title || actions) && (
        <div className="card-header">
          <div>
            <h3>{title}</h3>
            {subtitle && <div className="card-sub">{subtitle}</div>}
          </div>
          {actions}
        </div>
      )}
      <div className={`card-body ${flush ? 'flush' : ''}`}>{children}</div>
    </div>
  );
}

export function Stat({ label, value, meta, tone = '', icon }) {
  return (
    <div className={`stat ${tone}`}>
      {icon && <span className="stat-icon">{icon}</span>}
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {meta && <div className="stat-meta">{meta}</div>}
    </div>
  );
}

const TONE = {
  verified: 'green', present: 'green', active: 'green', accepted: 'green',
  rejected: 'red', failed: 'red', mismatch: 'red', absent: 'red', closed: 'gray',
  pending: 'orange', late: 'orange', paused: 'orange', superseded: 'gray',
  expired: 'gray', verified_pending: 'orange'
};
export function StatusBadge({ status }) {
  const key = String(status || '').toLowerCase();
  const tone = TONE[key] || 'blue';
  const label = key === 'verified' ? 'Verified'
              : key === 'rejected' ? 'Rejected'
              : key === 'failed' ? 'Failed'
              : key.charAt(0).toUpperCase() + key.slice(1);
  return <span className={`badge ${tone}`}><span className="dot" />{label}</span>;
}

export function Avatar({ name, size = 30 }) {
  return (
    <span className="avatar-sm" style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {initials(name)}
    </span>
  );
}

export function Empty({ emoji = '📭', title, hint }) {
  return (
    <div className="empty">
      <span className="emoji">{emoji}</span>
      <div style={{ fontWeight: 600, color: 'var(--navy-800)' }}>{title}</div>
      {hint && <div className="small mt-1">{hint}</div>}
    </div>
  );
}

export function Modal({ title, onClose, children, footer, wide }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={`modal ${wide ? 'wide' : ''}`} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, hint, error, children }) {
  return (
    <div className="field">
      {label && <label>{label}</label>}
      {children}
      {hint && !error && <span className="hint">{hint}</span>}
      {error && <span className="error">{error}</span>}
    </div>
  );
}