import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useLicense } from '../context/LicenseContext.jsx';
import { LicenseBanner } from '../components/license/LicenseParts.jsx';
import { navFor, NAV, ROLE_LABELS } from '../lib/nav.js';
import { initials } from '../lib/format.js';
import { describeLicense } from '../lib/license.js';

function currentTitle(pathname) {
  let best = null;
  for (const s of NAV) for (const i of s.items) {
    if ((pathname === i.to || pathname.startsWith(i.to + '/')) && (!best || i.to.length > best.to.length)) best = i;
  }
  if (pathname.startsWith('/app/profile')) return 'My Profile';
  return best?.label || 'Dashboard';
}

export default function AppLayout() {
  const { user, settings, logout } = useAuth();
  const { dark, setDark, toast } = useUI();
  const { license } = useLicense();
  const plan = describeLicense(license);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  // Close mobile sidebar / menus on navigation.
  useEffect(() => { setSidebarOpen(false); setMenuOpen(false); }, [pathname]);

  const title = currentTitle(pathname);
  useEffect(() => {
    document.title = `${title} · ${settings.company_name || 'Invoicer Pro'}`;
  }, [title, settings.company_name]);

  async function handleLogout() {
    await logout();
    toast('Signed out.', 'info');
    navigate('/login', { replace: true });
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar${sidebarOpen ? ' open' : ''}`} aria-label="Main navigation">
        <div className="sidebar-brand">
          <span className="logo-mark">IP</span>
          <span className="truncate">
            {settings.company_name || 'Invoicer Pro'}
            <span className="brand-sub">{ROLE_LABELS[user.role]} workspace</span>
          </span>
        </div>
        <nav className="sidebar-nav">
          {navFor(user.role).map(section => (
            <div className="nav-section" key={section.title}>
              <div className="nav-section-title">{section.title}</div>
              {section.items.map(item => (
                <NavLink key={item.to} to={item.to} end={item.end}
                  className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
                  <span className="nav-icon" aria-hidden="true">{item.icon}</span>
                  {item.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-footer">
          Invoicer Pro v3 · Offline-first
          {plan && <span className={`sidebar-plan tone-${plan.tone}`}>{plan.short}</span>}
        </div>
      </aside>
      <div className={`sidebar-overlay${sidebarOpen ? ' open' : ''}`} onClick={() => setSidebarOpen(false)} />

      <div className="main">
        <header className="topbar">
          <button className="btn btn-ghost btn-icon menu-toggle" onClick={() => setSidebarOpen(true)} aria-label="Open menu">☰</button>
          <div className="topbar-title">{title}</div>
          <div className="topbar-spacer" />
          {(user.role === 'admin' || user.role === 'sales') && pathname !== '/app/sales/new' && (
            <Link to="/app/sales/new" className="btn btn-primary btn-sm no-print">＋ New invoice</Link>
          )}
          <button className="btn btn-ghost btn-icon" onClick={() => setDark(d => !d)} title="Toggle theme" aria-label="Toggle theme">
            {dark ? '☀️' : '🌙'}
          </button>
          <div className="dropdown">
            <button className="user-chip" onClick={() => setMenuOpen(o => !o)} aria-haspopup="menu" aria-expanded={menuOpen}>
              <span className="avatar">{initials(user.name || user.username)}</span>
              <span className="user-chip-text">
                <span className="user-chip-name">{user.name || user.username}</span><br />
                <span className="user-chip-role">{ROLE_LABELS[user.role]}</span>
              </span>
            </button>
            {menuOpen && (
              <>
                <div style={{ position: 'fixed', inset: 0, zIndex: 299 }} onClick={() => setMenuOpen(false)} />
                <div className="dropdown-menu" role="menu">
                  <div className="dropdown-head">
                    <div className="strong small">{user.name || user.username}</div>
                    <div className="tiny muted">@{user.username} · {ROLE_LABELS[user.role]}</div>
                  </div>
                  <Link className="dropdown-item" to="/app/profile" role="menuitem">👤 Profile &amp; password</Link>
                  {user.role === 'admin' && <Link className="dropdown-item" to="/app/admin/settings" role="menuitem">⚙ Company settings</Link>}
                  {user.role === 'admin' && <Link className="dropdown-item" to="/app/admin/subscription" role="menuitem">🎟 Subscription</Link>}
                  <button className="dropdown-item danger" onClick={handleLogout} role="menuitem">↩ Sign out</button>
                </div>
              </>
            )}
          </div>
        </header>

        <LicenseBanner />

        <main className="content">
          <Outlet />
        </main>

        <footer className="app-footer no-print">
          <span>© {new Date().getFullYear()} {settings.company_name || 'Invoicer Pro'}</span>
          <span>Signed in as {user.username}</span>
        </footer>
      </div>
    </div>
  );
}

export function Forbidden() {
  return (
    <div className="status-page">
      <div className="status-code">403</div>
      <h2>No access</h2>
      <p>Your role doesn't include this section. Ask an administrator if you need access.</p>
      <Link to="/app" className="btn btn-primary">Back to dashboard</Link>
    </div>
  );
}

export function NotFound() {
  return (
    <div className="status-page">
      <div className="status-code">404</div>
      <h2>Page not found</h2>
      <p>The page you're looking for doesn't exist.</p>
      <Link to="/app" className="btn btn-primary">Back to dashboard</Link>
    </div>
  );
}
