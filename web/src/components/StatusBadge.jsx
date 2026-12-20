const VARIANTS = {
  CLAIMED: 'tag--accent',
  PICKED_UP: 'tag--sky',
  IN_TRANSIT: 'tag--sky',
  DELIVERED: 'tag--ok',
  CANCELLED: 'tag--muted',
  EXPIRED: 'tag--accent',
  ACTIVE: 'tag--sky',
  NEEDS_REVIEW: 'tag--accent',
  AWAITING_RECEIPT: 'tag--sky',
  COMPLETED: 'tag--ok',
  OPEN: 'tag--accent',
  FULFILLED: 'tag--ok',
  HIGH: 'tag--accent',
  CRITICAL: 'tag--accent',
  MEDIUM: 'tag--accent',
  LOW: 'tag--muted',
  NEW: 'tag--ok',
  GOOD: 'tag--sky',
  FAIR: 'tag--accent',
  PENDING: 'tag--accent',
  COLLECTED: 'tag--sky',
  RECEIVED: 'tag--ok',
};

const LABELS = {
  NEEDS_REVIEW: 'Needs review',
  AWAITING_RECEIPT: 'Awaiting receipt',
};

export default function StatusBadge({ status, className = '' }) {
  const key = String(status || '').toUpperCase();
  const label = LABELS[key] || key.replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  return <span className={`tag ${VARIANTS[key] || 'tag--muted'} ${className}`}>{label}</span>;
}
