import { NavLink } from 'react-router-dom';
import AppLayout from '../../components/Layout';

const LINKS = [
  { to: '/volunteer', label: 'Duty desk', end: true },
  { to: '/volunteer/pickup', label: 'Pick up bundles' },
  { to: '/volunteer/needs', label: 'Shelter needs' },
  { to: '/volunteer/deliveries', label: 'My deliveries' },
];

export default function VolunteerShell({ children }) {
  return (
    <AppLayout>
      <nav className="vol-subnav" aria-label="Volunteer pages">
        <div className="segmented">
          {LINKS.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.end}
              className={({ isActive }) => `segmented-btn ${isActive ? 'is-active' : ''}`}
            >
              {link.label}
            </NavLink>
          ))}
        </div>
      </nav>
      {children}
    </AppLayout>
  );
}
