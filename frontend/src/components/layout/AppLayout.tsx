import { Gift, LogOut, Menu, Settings, Sparkles, UserRound, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import Snowfall from '../ui/Snowfall';
import { useAuth } from '../../auth/AuthContext';
import { localTestMode } from '../../auth/config';

const NAV_ITEMS = [
  { to: '/', label: 'Home', end: true },
  { to: '/organizations', label: 'Groups', end: false },
  { to: '/events', label: 'My Events', end: false },
  { to: '/gift-ideas', label: 'Gift Ideas', end: false },
];

export const AppLayout = () => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const { user, status, logout } = useAuth();
  const navigate = useNavigate();
  const authenticated = status === 'authenticated';
  const accountName = user?.name?.trim() || user?.email || user?.username || 'Account';
  const initials = accountName.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('');

  useEffect(() => {
    if (!accountMenuOpen) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (event.target instanceof Node && !accountMenuRef.current?.contains(event.target)) setAccountMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [accountMenuOpen]);

  const signOut = async (switchTestAccount = false) => {
    setAccountMenuOpen(false);
    setMobileOpen(false);
    await logout();
    navigate(switchTestAccount && localTestMode ? '/auth' : '/', { replace: true });
  };

  const closeMenus = () => {
    setAccountMenuOpen(false);
    setMobileOpen(false);
  };

  return (
    <div className="sss-shell">
      <Snowfall />

      <header className="sss-header">
        <div className="sss-header-inner">
          <Link to="/" className="sss-brand" onClick={closeMenus}>
            <span className="sss-brand-badge">
              <Gift size={19} strokeWidth={2.2} />
            </span>
            <span>Secret Santa, Sorted</span>
          </Link>

          {localTestMode && <span role="status" className="sss-local-indicator">LOCAL TESTING MODE</span>}

          <nav className={`sss-nav${mobileOpen ? ' open' : ''}`} aria-label="Main navigation">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `sss-nav-link${isActive ? ' active' : ''}`}
                onClick={closeMenus}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="sss-header-actions">
            {authenticated && <Link
              to="/events/new"
              className="sss-btn sss-btn-primary sss-btn-sm sss-header-create"
              onClick={closeMenus}
            ><Sparkles size={14} /><span>New Exchange</span></Link>}

            {authenticated ? <div className="sss-account-menu-wrap" ref={accountMenuRef}>
              <button
                type="button"
                className="sss-account-trigger"
                aria-label={`Account menu, signed in as ${accountName}`}
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                onClick={() => setAccountMenuOpen((open) => !open)}
              >
                <span className="sss-avatar-btn" aria-hidden="true">{initials || 'SS'}</span>
                <span className="sss-account-identity"><span>Signed in as</span><strong>{accountName}</strong></span>
              </button>
              {accountMenuOpen && <div className="sss-account-menu" role="menu" aria-label="Account menu">
                <div className="sss-account-menu-heading">
                  <span>Signed in as</span>
                  <strong>{accountName}</strong>
                  {user?.email && user.email !== accountName && <small>{user.email}</small>}
                </div>
                <Link role="menuitem" to="/profile?section=profile" onClick={closeMenus}><UserRound size={16} />My Profile</Link>
                <Link role="menuitem" to="/profile?section=preferences" onClick={closeMenus}><Settings size={16} />Account Settings</Link>
                {localTestMode && <button type="button" role="menuitem" onClick={() => void signOut(true)}><UserRound size={16} />Switch Test Account</button>}
                <button type="button" role="menuitem" className="sss-account-signout" onClick={() => void signOut()}><LogOut size={16} />Sign Out</button>
              </div>}
            </div> : <Link to="/auth" className="sss-btn sss-btn-primary sss-btn-sm" onClick={closeMenus}>Sign In</Link>}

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
        Secret Santa, Sorted — Thoughtful gifts for teams, friends, and family.
      </footer>
    </div>
  );
};
