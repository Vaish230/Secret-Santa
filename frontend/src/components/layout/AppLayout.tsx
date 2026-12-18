import { Bell, Gift, LogOut, Menu, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import Snowfall from '../ui/Snowfall';
import { useAuth } from '../../auth/AuthContext';

const NAV_ITEMS = [
  { to: '/', label: 'Home', end: true },
  { to: '/organizations', label: 'Organisations', end: false },
  { to: '/events', label: 'My Events', end: false },
  { to: '/reveal-party', label: 'Reveal Party', end: false },
  { to: '/gift-ideas', label: 'Gift Ideas', end: false },
  { to: '/leaderboard', label: 'Leaderboard', end: false },
  { to: '/chat', label: 'Gift Chat', end: false },
];

export const AppLayout = () => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, status, logout } = useAuth();
  const navigate = useNavigate();
  const authenticated = status === 'authenticated';
  const initials = (user?.name ?? user?.email ?? 'SS').split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('');

  return (
    <div className="sss-shell">
      <Snowfall />

      <header className="sss-header">
        <div className="sss-header-inner">
          <Link to="/" className="sss-brand" onClick={() => setMobileOpen(false)}>
            <span className="sss-brand-badge">
              <Gift size={19} strokeWidth={2.2} />
            </span>
            <span>Secret Santa, Sorted</span>
          </Link>

          <nav className={`sss-nav${mobileOpen ? ' open' : ''}`} aria-label="Main navigation">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `sss-nav-link${isActive ? ' active' : ''}`}
                onClick={() => setMobileOpen(false)}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="sss-header-actions">
            {authenticated ? <Link
              to="/events/new"
              className="sss-btn sss-btn-primary sss-btn-sm"
              style={{ display: 'inline-flex' }}
            ><Sparkles size={14} /><span>New Exchange</span></Link> : <Link to="/auth" className="sss-btn sss-btn-primary sss-btn-sm">Sign in</Link>}

            {authenticated && <button
              type="button"
              className="sss-icon-btn"
              aria-label="Notifications"
              title="Notifications"
            >
              <Bell size={17} />
              <span
                style={{
                  position: 'absolute',
                  top: 7,
                  right: 8,
                  width: 7,
                  height: 7,
                  borderRadius: '50%',
                  background: 'var(--color-crimson-600)',
                }}
              />
            </button>}

            {authenticated && <Link
              to="/profile"
              className="sss-avatar-btn"
              aria-label="Profile and Settings"
              title="Profile & Settings"
            >
              {initials || 'SS'}
            </Link>}

            {authenticated && <button type="button" className="sss-icon-btn" aria-label="Sign out" title="Sign out" onClick={async () => { await logout(); navigate('/auth'); }}><LogOut size={17} /></button>}

            <button
              type="button"
              className="sss-icon-btn sss-mobile-toggle"
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((prev) => !prev)}
            >
              {mobileOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
      </header>

      <main className="sss-main">
        <Outlet />
      </main>

      <footer className="sss-footer">
        Secret Santa, Sorted — Designed for teams, departments, and organizations. Because the best
        gifts are thoughtful surprises.
      </footer>
    </div>
  );
};
