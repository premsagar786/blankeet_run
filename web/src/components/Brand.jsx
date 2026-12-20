export function Snowflake({ className = 'h-5 w-5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <g stroke="currentColor" strokeWidth="1.4" strokeLinecap="square">
        <path d="M12 2v20" />
        <path d="M3.34 7l17.32 10" />
        <path d="M20.66 7L3.34 17" />
        <path d="M12 5.5l2.2-2.2M12 5.5L9.8 3.3" />
        <path d="M12 18.5l2.2 2.2M12 18.5l-2.2 2.2" />
        <path d="M5.3 8.9L2.4 8.4M6.2 10.4l-2.6 1.1" />
        <path d="M18.7 15.1l2.9.5M17.8 13.6l2.6-1.1" />
        <path d="M18.7 8.9l2.9-.5M17.8 10.4l2.6 1.1" />
        <path d="M5.3 15.1l-2.9.5M6.2 13.6l-2.6-1.1" />
      </g>
    </svg>
  );
}

export function Wordmark({ compact = false }) {
  return (
    <span className="brandmark">
      <span className="brandglyph">
        <Snowflake className="h-4 w-4" />
      </span>
      <span>
        <span className="brandname">Blanket Run</span>
        {compact ? null : <span className="brandline">Every Blanket Finds a Home.</span>}
      </span>
    </span>
  );
}
