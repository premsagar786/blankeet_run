import { useEffect, useState } from 'react';

/** A thumbnail that opens a full-screen inspection dialog. */
export default function DonationPhoto({ src, alt, className = '', emptyLabel = 'No photo' }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    function onKeyDown(event) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('keydown', onKeyDown);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previous;
    };
  }, [open]);

  if (!src) {
    return <div className={`photo-thumb photo-thumb--empty ${className}`}>{emptyLabel}</div>;
  }

  return (
    <>
      <button
        type="button"
        className={`photo-thumb ${className}`}
        onClick={() => setOpen(true)}
        aria-label={`View full photo: ${alt}`}
      >
        <img src={src} alt={alt} loading="lazy" />
      </button>

      {open ? (
        <div
          className="lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={alt}
          onClick={() => setOpen(false)}
        >
          <div className="lightbox-inner" onClick={(event) => event.stopPropagation()}>
            <img src={src} alt={alt} />
            <div className="lightbox-bar">
              <span>{alt}</span>
              <button type="button" className="btn btn--secondary btn--sm" onClick={() => setOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
