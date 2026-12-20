import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import { ROLE_PATHS, quantityLabel, formatTime } from '../lib/format';
import { usePollingApi } from '../lib/useApi';
import { Wordmark } from '../components/Brand';
import DonationMap from '../components/DonationMap';

const STEPS = [
  {
    title: 'Offer what you have',
    body: 'The public submits a donation with a photo, quantity, address, and a pin on the map. No account needed.',
  },
  {
    title: 'Ask for what is needed',
    body: 'Shelters create versioned requests with an urgency and a clear remaining need.',
  },
  {
    title: 'Reserve without double-claiming',
    body: 'A volunteer claim moves stock from available to reserved in one conditional DynamoDB transaction.',
  },
  {
    title: 'Close the loop',
    body: 'Pickup, transit, delivery, and shelter receipt each update inventory and the audit trail.',
  },
];

const GUARANTEES = [
  {
    tag: 'Correctness',
    title: 'No double claims',
    body: 'Two volunteers can press Claim at the same instant. One conditional transaction wins. The other gets a clear 409 with the live available quantity.',
  },
  {
    tag: 'Change safety',
    title: 'Requests can change mid-delivery',
    body: 'Editing a shelter request increments its version and flags every active delivery for review. Collected stock and claim quantities are never rewritten.',
  },
  {
    tag: 'Accountability',
    title: 'Every step is recorded',
    body: 'Inventory moves, claim transitions, request revisions, and delivery receipts all write audit entries, most inside the same transaction as the change.',
  },
];

const WALKTHROUGH_STEPS = [
  'A public donor puts 12 blankets from Delhi NCR on the live map.',
  'A volunteer collects the offer and a collection point records the drop-off.',
  'The collection point holds 10 blankets and 10 jackets.',
  'A night shelter asks for 6 blankets and 4 jackets.',
  'Aditya claims 6 blankets. Sneha tries 5 and is rejected with 4 available.',
  'The shelter raises its blanket request to 10. Aditya\u2019s delivery is flagged for review.',
  'Pickup is confirmed, the admin approves the revision, and 4 more blankets are planned.',
  'Aditya delivers, the shelter confirms receipt, and the audit trail shows every step.',
];

const SCENES = [
  {
    src: '/images/donation-drive.jpg',
    alt: 'Volunteers handing folded clothes and blankets to elderly women at a community event in India',
    kicker: 'Collection drives',
    title: 'A box on the shelf becomes a warm night.',
    body: 'Collection points log every bundle, condition, and drop-off so volunteers know exactly what is ready to move.',
  },
  {
    src: '/images/indian-blankets.jpg',
    alt: 'Traditional blankets and woven textiles of North-East India',
    kicker: 'Shelter requests',
    title: 'Needs stay visible, versioned, and honest.',
    body: 'Shelters request specific items and quantities. Changes are tracked, and active deliveries are flagged for review.',
  },
  {
    src: '/images/community-distribution.jpg',
    alt: 'Neighbours handing clothing to children and families during a community distribution drive in India',
    kicker: 'Last-mile delivery',
    title: 'Every handover closes a loop.',
    body: 'Volunteers carry reserved stock from point to shelter, with receipt confirmation and an audit entry at each step.',
  },
];

const HERO_SLIDES = [
  {
    src: '/images/community-distribution.jpg',
    alt: 'Volunteers and neighbours handing clothing to families at a community distribution drive in India',
    kicker: 'In the community',
    caption: 'Clothing and blanket drives reach families through local volunteers.',
  },
  {
    src: '/images/donation-drive.jpg',
    alt: 'Volunteers handing folded clothes and blankets to elderly women at a community event in India',
    kicker: 'Collection drives',
    caption: 'Collection points log every bundle, condition, and drop-off so volunteers know what is ready to move.',
  },
  {
    src: '/images/indian-blankets.jpg',
    alt: 'Traditional blankets and woven textiles of North-East India',
    kicker: 'Shelter requests',
    caption: 'Shelters request specific items and quantities — changes are tracked and deliveries stay honest.',
  },
  {
    src: '/images/winter-street.jpg',
    alt: 'A winter street scene in Kolkata at dusk',
    kicker: 'Winter response',
    caption: 'Every pickup and delivery closes the loop from a donor’s shelf to a warm night.',
  },
];

const SLIDE_INTERVAL_MS = 5200;

function HeroSlideshow() {
  const [slideIndex, setSlideIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return undefined;
    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) return undefined;
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        setSlideIndex((current) => (current + 1) % HERO_SLIDES.length);
      }
    }, SLIDE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [paused]);

  const activeSlide = HERO_SLIDES[slideIndex];

  return (
    <figure
      className="hero-photo"
      aria-label="Community photo highlights"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <div className="hero-slides">
        {HERO_SLIDES.map((slide, index) => (
          <img
            key={slide.src}
            src={slide.src}
            alt={slide.alt}
            className={`hero-slide ${index === slideIndex ? 'is-active' : ''}`}
            aria-hidden={index !== slideIndex}
            loading={index === 0 ? 'eager' : 'lazy'}
          />
        ))}
      </div>

      <div className="hero-slides-dots" role="tablist" aria-label="Choose hero photo">
        {HERO_SLIDES.map((slide, index) => (
          <button
            key={slide.src}
            type="button"
            role="tab"
            aria-selected={index === slideIndex}
            aria-label={`Photo ${index + 1} of ${HERO_SLIDES.length}: ${slide.kicker}`}
            className={`hero-dot ${index === slideIndex ? 'is-active' : ''}`}
            onClick={() => setSlideIndex(index)}
          />
        ))}
      </div>

      <figcaption key={activeSlide.src}>
        <span className="tag tag--solid">{activeSlide.kicker}</span>
        <span>{activeSlide.caption}</span>
      </figcaption>
    </figure>
  );
}

export default function Landing() {
  const { user } = useAuth();
  const dashboardPath = user ? ROLE_PATHS[user.role] : null;
  const live = usePollingApi('/public/donations/summary', 15000);

  const totals = live.data?.totals;
  const areas = live.data?.areas || [];
  const recent = live.data?.recent || [];
  const areaPoints = areas.map((area) => ({
    id: area.area,
    lat: area.lat,
    lng: area.lng,
    label: area.area,
    sublabel: `${area.itemCount} items · ${area.donationCount} pledge${area.donationCount === 1 ? '' : 's'}`,
    quantity: area.itemCount,
    status: 'PENDING',
    area: area.area,
  }));

  return (
    <div className="shell">
      <header className="topbar">
        <div className="container topbar-inner">
          <Link to="/" aria-label="Blanket Run home">
            <Wordmark />
          </Link>
          <nav className="nav ml-auto" aria-label="Page">
            <a href="#live" className="navlink">
              Live map
            </a>
            <a href="#how-it-works" className="navlink">
              How it works
            </a>
            <a href="#walkthrough" className="navlink">
              Worked example
            </a>
          </nav>
          <div className="topbar-actions">
            <Link to="/donate" className="btn btn--secondary btn--sm">
              Donate
            </Link>
            {dashboardPath ? (
              <Link to={dashboardPath} className="btn btn--primary btn--sm">
                Open dashboard
              </Link>
            ) : (
              <Link to="/login" className="btn btn--primary btn--sm">
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>

      <main>
        <section className="hero" aria-labelledby="hero-title">
          <div className="container hero-grid">
            <div className="hero-copy">
              <span className="eyebrow eyebrow--accent">Winter donation coordination across India</span>
              <h1 id="hero-title" className="display">
                Every Blanket Finds a Home.
              </h1>
              <p className="hero-lede">
                Blanket Run replaces the spreadsheet and group-chat scramble with one coordination surface for
                public donation offers, shelter needs, volunteer pickups, and deliveries.
              </p>
              <p className="hero-lede hero-lede--soft">
                The hard part is not the form. It is never claiming the same stock twice, even when two
                volunteers click at once.
              </p>
              <div className="hero-actions">
                <Link to="/donate" className="btn btn--primary btn--lg">
                  Donate blankets
                </Link>
                <Link to={dashboardPath || '/login'} className="btn btn--secondary btn--lg">
                  {dashboardPath ? 'Open your dashboard' : 'Sign in to coordinate'}
                </Link>
                <a href="#live" className="link">
                  See the live map
                </a>
              </div>
              <p className="hero-note">
                <span>Public donation map</span>
                <span>Atomic reservations</span>
                <span>Request versioning</span>
                <span>Full audit trail</span>
              </p>
            </div>

            <div className="hero-visual">
              <HeroSlideshow />

              <div className="proof" aria-label="Reservation proof: two simultaneous claims, one winner">
                <div className="proof-head">
                  <span className="proof-title">Reservation proof</span>
                  <span className="tag tag--ok">One winner</span>
                </div>
                <div className="proof-rows">
                  <div className="proof-row">
                    <span className="ink2">Volunteer A claims 6</span>
                    <span className="status">201</span>
                    <span className="state">reserved</span>
                  </div>
                  <div className="proof-row">
                    <span className="ink2">Volunteer B claims 5</span>
                    <span className="status">409</span>
                    <span className="state">4 available</span>
                  </div>
                </div>
                <div className="proof-figures">
                  <div className="proof-figure">
                    <span>Available</span>
                    <strong>4</strong>
                  </div>
                  <div className="proof-figure">
                    <span>Reserved</span>
                    <strong>6</strong>
                  </div>
                  <div className="proof-figure">
                    <span>Total</span>
                    <strong>10</strong>
                  </div>
                </div>
                <div className="proof-foot">
                  <span className="block">BND-101</span>
                  <span className="block">available + reserved + delivered = quantity</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="live" className="section live-section" aria-labelledby="live-heading">
          <div className="container">
            <div className="live-head">
              <div className="live-head-copy">
                <span className="eyebrow">Live across India</span>
                <h2 id="live-heading" className="section-title-lg">
                  The city&apos;s blanket pledge, right now.
                </h2>
                <p className="section-copy">
                  Every public offer lands here within seconds. The map groups pledges by metro area; exact
                  addresses and contact details stay behind sign-in.
                </p>
              </div>
              <div className="live-head-actions">
                <span className="live-updated">
                  <span className={`live-dot ${live.error ? 'live-dot--off' : ''}`} />
                  {live.data ? `Updated ${formatTime(live.data.generatedAt)}` : 'Connecting to the live feed'}
                </span>
                <Link to="/donate" className="btn btn--primary">
                  Donate blankets
                </Link>
              </div>
            </div>

            <div className="live-grid">
              <div className="live-side">
                <div className="live-figures">
                  <div className="live-figure live-figure--accent">
                    <span>Blankets pledged</span>
                    <strong>{totals ? totals.blanketCount : '\u2014'}</strong>
                    <small>All public offers, including received</small>
                  </div>
                  <div className="live-figure">
                    <span>Items pledged</span>
                    <strong>{totals ? totals.itemCount : '\u2014'}</strong>
                    <small>Blankets, jackets, bags, and more</small>
                  </div>
                  <div className="live-figure live-figure--accent">
                    <span>Waiting for pickup</span>
                    <strong>{totals ? totals.pendingCount : '\u2014'}</strong>
                    <small>Offers a volunteer can collect now</small>
                  </div>
                  <div className="live-figure live-figure--sky">
                    <span>Metro areas</span>
                    <strong>{totals ? totals.areaCount : '\u2014'}</strong>
                    <small>{totals ? `${totals.donorCount} donors` : 'Across India'}</small>
                  </div>
                </div>

                <div className="live-recent panel">
                  <div className="live-recent-head">
                    <span>Latest offers</span>
                    <span>Metro view</span>
                  </div>
                  {recent.length === 0 ? (
                    <p className="live-recent-empty">
                      No offers yet. The first one will appear here immediately.
                    </p>
                  ) : (
                    <ul>
                      {recent.slice(0, 4).map((entry) => (
                        <li key={entry.donationId}>
                          <span className="live-recent-name">{entry.donorDisplay}</span>
                          <span className="live-recent-item">
                            {quantityLabel(entry.quantity, entry.itemType)}
                          </span>
                          <span className="live-recent-area">{entry.area}</span>
                          <time className="live-recent-time">{formatTime(entry.createdAt)}</time>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="map-panel panel">
                <div className="map-panel-head">
                  <div>
                    <h3 className="map-panel-title">Pledges by metro area</h3>
                    <p className="map-panel-note">
                      {areas.length
                        ? `${areas.length} active area${areas.length === 1 ? '' : 's'} · bubble size = items pledged`
                        : 'Waiting for the first public offer'}
                    </p>
                  </div>
                  <span className={`tag ${live.error ? 'tag--muted' : 'tag--ok'}`}>
                    {live.error ? 'Offline' : 'Live'}
                  </span>
                </div>
                <DonationMap
                  points={areaPoints}
                  height={390}
                  caption="Bubble size = items pledged"
                />
                <p className="map-panel-foot">
                  {live.error
                    ? 'The live feed could not refresh and will retry automatically. You can still submit a donation.'
                    : 'Aggregated by metro area. Exact pickup addresses stay private. Totals refresh every 15 seconds.'}
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="section" aria-labelledby="scenes-heading">
          <div className="container">
            <div className="section-intro">
              <span className="eyebrow">Why it matters</span>
              <h2 id="scenes-heading" className="section-title-lg">
                From a shelf to a street corner.
              </h2>
              <p className="section-copy">
                Winter donation drives work when what is given, what is needed, and who is carrying it stay in
                step. Blanket Run keeps that chain of custody visible from offer to receipt.
              </p>
            </div>

            <div className="scene-grid">
              {SCENES.map((scene) => (
                <article key={scene.title} className="scene-card">
                  <div className="scene-photo">
                    <img src={scene.src} alt={scene.alt} loading="lazy" />
                  </div>
                  <div className="scene-body">
                    <span className="eyebrow">{scene.kicker}</span>
                    <h3 className="scene-title">{scene.title}</h3>
                    <p className="scene-copy">{scene.body}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="how-it-works" className="section section--tinted">
          <div className="container">
            <div className="section-intro">
              <span className="eyebrow">How it works</span>
              <h2 className="section-title-lg">One chain of custody, four roles.</h2>
              <p className="section-copy">
                Admins oversee the city. Collection managers count stock. Shelter managers state need.
                Volunteers move it. Nobody has to guess which spreadsheet is current.
              </p>
            </div>

            <ol className="four">
              {STEPS.map((step, index) => (
                <li key={step.title}>
                  <span className="step-no">{String(index + 1).padStart(2, '0')}</span>
                  <h3 className="step-title">{step.title}</h3>
                  <p className="step-body">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="section">
          <div className="container">
            <div className="section-intro">
              <span className="eyebrow">Built for real drives</span>
              <h2 className="section-title-lg">Built around the three ways donation drives fail.</h2>
              <p className="section-copy">
                Donation drives break on double-counted stock, stale requests, and handovers nobody can trace.
                Blanket Run closes all three.
              </p>
            </div>

            <div className="three">
              {GUARANTEES.map((item) => (
                <article key={item.title}>
                  <span className="tag tag--muted">{item.tag}</span>
                  <h3 className="article-title mt-3">{item.title}</h3>
                  <p className="article-body">{item.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="walkthrough" className="section section--tinted">
          <div className="container split">
            <div>
              <span className="eyebrow">Worked example</span>
              <h2 className="section-title-lg">A conflict, a changed request, and a completed delivery.</h2>
              <p className="section-copy">
                Start with the concurrency check in your terminal, then follow the same story through the
                dashboards: a claim conflict, a revised shelter request, and a delivery confirmed with receipt.
              </p>
              <div className="terminal">
                <p className="terminal-label">Terminal check</p>
                <code className="code">npm run verify:concurrency</code>
                <p className="small muted mt-2">
                  Two simultaneous claims. Exactly one succeeds. The stock invariant prints at the end.
                </p>
              </div>
            </div>

            <ol className="step-list">
              {WALKTHROUGH_STEPS.map((step, index) => (
                <li key={step}>
                  <span className="step-no">{String(index + 1).padStart(2, '0')}</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="cta">
          <div className="container">
            <div className="cta-inner">
              <div>
                <h2 className="cta-title">Ready to move winter stock?</h2>
                <p className="cta-copy">
                  Sign in with your organisation account to open your role dashboard, or offer a pickup from
                  anywhere in the city without an account.
                </p>
              </div>
              <div className="cta-actions">
                <Link to="/donate" className="btn btn--secondary btn--lg">
                  Donate blankets
                </Link>
                <Link to={dashboardPath || '/login'} className="btn btn--primary btn--lg">
                  {dashboardPath ? 'Open your dashboard' : 'Sign in'}
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-foot">
        <div className="container pagefoot-inner">
          <Wordmark compact />
          <p className="pagefoot-tagline">Every Blanket Finds a Home.</p>
          <nav className="pagefoot-links" aria-label="Footer">
            <Link to="/donate" className="link">
              Donate
            </Link>
            <Link to="/credits" className="link">
              Photo credits
            </Link>
            <Link to="/login" className="link">
              Sign in
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
