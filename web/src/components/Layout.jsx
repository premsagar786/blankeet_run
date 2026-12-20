import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { ROLE_PATHS, roleLabel } from '../lib/format';
import { Wordmark } from './Brand';

export default function AppLayout({ children }) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const dashboardPath = ROLE_PATHS[user.role] || '/';

  function handleSignOut() {
    signOut();
    navigate('/login');
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="container topbar-inner">
          <Link to="/" aria-label="Blanket Run home">
            <Wordmark compact />
          </Link>

          <nav className="nav" aria-label="Main">
            <NavLink to={dashboardPath} className="navlink">
              Dashboard
            </NavLink>
            <Link to="/" className="navlink">
              About
            </Link>
          </nav>

          <div className="userbox">
            <div className="usermeta">
              <strong>{user.fullName}</strong>
              <span>{user.affiliation ? user.affiliation.name : 'City winter response'}</span>
            </div>
            <span className="rolechip">{user.roleLabel || roleLabel(user.role)}</span>
            <button type="button" onClick={handleSignOut} className="btn btn--ghost btn--sm">
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="container py-6 sm:py-8">{children}</main>

      <footer className="pagefoot">
        <div className="container pagefoot-inner">
          <span>Blanket Run. Every Blanket Finds a Home.</span>
          <span>Coordination data is visible only to authorised roles.</span>
        </div>
      </footer>
    </div>
  );
}
