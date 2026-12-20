export function cx(...parts) {
  return parts.filter(Boolean).join(' ');
}

export function Card({ className = '', children, ...rest }) {
  return (
    <div className={cx('panel', className)} {...rest}>
      {children}
    </div>
  );
}

const BUTTON_VARIANTS = {
  primary: 'btn--primary',
  warm: 'btn--warm',
  secondary: 'btn--secondary',
  ghost: 'btn--ghost',
  danger: 'btn--danger',
};

const BUTTON_SIZES = {
  sm: 'btn--sm',
  md: '',
  lg: 'btn--lg',
};

export function Button({ variant = 'primary', size = 'md', type = 'button', className = '', children, ...rest }) {
  return (
    <button
      type={type}
      className={cx('btn', BUTTON_VARIANTS[variant] || BUTTON_VARIANTS.primary, BUTTON_SIZES[size], className)}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Input({ className = '', ...rest }) {
  return <input className={cx('input', className)} {...rest} />;
}

export function Select({ className = '', children, ...rest }) {
  return (
    <select className={cx('select', className)} {...rest}>
      {children}
    </select>
  );
}

export function Textarea({ className = '', rows = 3, ...rest }) {
  return <textarea rows={rows} className={cx('textarea', className)} {...rest} />;
}

export function Field({ label, hint, children, className = '' }) {
  return (
    <label className={cx('field', className)}>
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function StatRow({ children, className = '' }) {
  return <div className={cx('stat-row', className)}>{children}</div>;
}

export function StatCard({ label, value, hint, tone = 'ink' }) {
  return (
    <div
      className={cx(
        'stat',
        tone === 'accent' || tone === 'amber' || tone === 'rose' ? 'stat--accent' : '',
        tone === 'sky' || tone === 'brand' ? 'stat--sky' : '',
      )}
    >
      <p className="stat-label">{label}</p>
      <p className="stat-value">{value}</p>
      {hint ? <p className="stat-hint">{hint}</p> : null}
    </div>
  );
}

const BANNER_VARIANTS = {
  info: 'banner--info',
  success: 'banner--success',
  warning: 'banner--warning',
  error: 'banner--error',
};

export function Banner({ tone = 'info', title, children, className = '', onDismiss }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cx('banner', BANNER_VARIANTS[tone], className)}
    >
      <div className="banner-body">
        {title ? <span className="banner-title">{title}</span> : null}
        {children ? <div>{children}</div> : null}
      </div>
      {onDismiss ? (
        <button type="button" onClick={onDismiss} className="banner-close" aria-label="Dismiss message">
          Close
        </button>
      ) : null}
    </div>
  );
}

const BADGE_VARIANTS = {
  slate: 'tag--muted',
  brand: 'tag--sky',
  amber: 'tag--accent',
  emerald: 'tag--ok',
  rose: 'tag--accent',
};

export function Badge({ children, tone = 'slate', className = '' }) {
  return <span className={cx('tag', BADGE_VARIANTS[tone] || BADGE_VARIANTS.slate, className)}>{children}</span>;
}

export function Progress({ value, max, label }) {
  const total = Number(max) || 0;
  const current = Number(value) || 0;
  const pct = total ? Math.min(100, Math.round((current / total) * 100)) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="small muted">{label || `${current} of ${total}`}</span>
        <span className="mono small ink2">{pct}%</span>
      </div>
      <div
        className="progress mt-2"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label || 'Progress'}
      >
        <div className="progress-fill" style={{ transform: `scaleX(${pct / 100})` }} />
      </div>
    </div>
  );
}

export function EmptyState({ title, description, action }) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      {description ? <p className="empty-body">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Spinner({ label = 'Loading' }) {
  return (
    <span className="spinner" role="status">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2.5" opacity="0.3" />
        <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="2.5" />
      </svg>
      {label}
    </span>
  );
}

export function LoadingBlock({ label = 'Loading' }) {
  return (
    <div className="skeleton" role="status" aria-live="polite">
      <span className="skeleton-label">{label}</span>
      <span className="skeleton-line" />
      <span className="skeleton-line" />
      <span className="skeleton-line" />
    </div>
  );
}

export function PageHeader({ title, description, actions }) {
  return (
    <div className="page-head">
      <div>
        <h1 className="page-title">{title}</h1>
        {description ? <p className="page-sub">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function SectionHeading({ title, description, action }) {
  return (
    <div className="section-head">
      <div>
        <h2 className="section-title">{title}</h2>
        {description ? <p className="section-note">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function ErrorBanner({ error, onRetry }) {
  if (!error) return null;
  return (
    <Banner tone="error" title="Something went wrong" className="mb-4">
      <p>{error.message}</p>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="link mt-2">
          Try again
        </button>
      ) : null}
    </Banner>
  );
}
