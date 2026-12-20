import { Link } from 'react-router-dom';
import { Wordmark } from '../components/Brand';

const PHOTOS = [
  {
    file: '/images/community-distribution.jpg',
    alt: 'Neighbours handing clothing to children and families at a community distribution drive',
    title: 'Diwali Clothes Distribution Drive by social worker Shikhar Soni',
    author: 'Shikhar01',
    source: 'https://commons.wikimedia.org/wiki/File:DIWALI_CLOTHES_DISTRIBUTION_DRIVE_BY_SOCIAL_WORKER_SHIKHAR_SONI.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    changes: 'Cropped and resized for web use.',
  },
  {
    file: '/images/donation-drive.jpg',
    alt: 'Volunteers handing folded clothes and blankets to elderly women at a community event',
    title: 'Cloths to old people',
    author: 'Chigurupati vimala',
    source: 'https://commons.wikimedia.org/wiki/File:Cloths_to_old_people.jpg',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    changes: 'Resized for web use.',
  },
  {
    file: '/images/indian-blankets.jpg',
    alt: 'Traditional blankets and woven textiles of North-East India',
    title: 'Blankets of NE India',
    author: 'Steve Evans from Citizen of the World',
    source: 'https://commons.wikimedia.org/wiki/File:Blankets_of_NE_India_(10368356).jpg',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
    changes: 'Resized for web use.',
  },
  {
    file: '/images/winter-street.jpg',
    alt: 'People resting under blankets on a city footpath in Kolkata',
    title: 'Kolkata (4125353522)',
    author: 'M M from Switzerland',
    source: 'https://commons.wikimedia.org/wiki/File:Kolkata_(4125353522).jpg',
    license: 'CC BY-SA 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/2.0/',
    changes: 'Cropped and resized for web use.',
  },
];

export default function Credits() {
  return (
    <div className="shell">
      <header className="topbar">
        <div className="container topbar-inner">
          <Link to="/" aria-label="Blanket Run home">
            <Wordmark />
          </Link>
          <div className="topbar-actions ml-auto">
            <Link to="/" className="btn btn--ghost btn--sm">
              Back to home
            </Link>
            <Link to="/donate" className="btn btn--primary btn--sm">
              Donate
            </Link>
          </div>
        </div>
      </header>

      <main className="container credits-main">
        <span className="eyebrow eyebrow--accent">Attribution</span>
        <h1 className="section-title-lg">Photography credits</h1>
        <p className="section-copy">
          Donation imagery on Blanket Run comes from Wikimedia Commons contributors and is used under the
          licences listed below. Sample donation photos inside the seeded local database reuse these images.
        </p>

        <ul className="credits-list">
          {PHOTOS.map((photo) => (
            <li key={photo.file} className="credit-item panel">
              <img className="credit-thumb" src={photo.file} alt={photo.alt} loading="lazy" />
              <div className="credit-body">
                <h2 className="credit-title">{photo.title}</h2>
                <p className="small muted">
                  By {photo.author} ·{' '}
                  <a className="link" href={photo.licenseUrl} target="_blank" rel="noopener noreferrer">
                    {photo.license}
                  </a>
                </p>
                <p className="small muted">{photo.changes}</p>
                <a className="link small" href={photo.source} target="_blank" rel="noopener noreferrer">
                  View original on Wikimedia Commons
                </a>
              </div>
            </li>
          ))}
        </ul>

        <p className="small muted">
          Map tiles and data © OpenStreetMap contributors, available under the Open Database Licence.
        </p>
      </main>
    </div>
  );
}
