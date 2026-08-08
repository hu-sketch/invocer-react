import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext.jsx';
import Inventory      from './Inventory.jsx';
import CreateInvoice  from './CreateInvoice.jsx';
import InvoiceHistory from './InvoiceHistory.jsx';
import SalesReport    from './SalesReport.jsx';

const TABS = [
  { id: 'inventory', label: 'Inventory' },
  { id: 'invoice',   label: 'Create Invoice' },
  { id: 'history',   label: 'Invoices' },
  { id: 'report',    label: 'Sales Report' },
];

export default function Dashboard() {
  const [activeTab,    setActiveTab]  = useState('inventory');
  const [dropdownOpen, setDropdown]   = useState(false);
  const [search,       setSearch]     = useState('');

  const { user, logout, dark, setDark } = useApp();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate('/', { replace: true });
  }

  return (
    <>
      {/* ── Topbar ── */}
      <header className="topbar">
        <div className="brand">Invoicer Pro</div>

        <nav className="topbar-nav">
          {TABS.map(t => (
            <button
              key={t.id}
              className={`tab-btn${activeTab === t.id ? ' active' : ''}`}
              onClick={() => setActiveTab(t.id)}
            >
              {t.label}
            </button>
          ))}

          {activeTab === 'inventory' && (
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="🔍 Search inventory…"
              style={{
                padding: '8px 12px', borderRadius: 10,
                border: '1px solid var(--border)',
                background: 'var(--bg)', color: 'var(--text)',
                fontSize: 14, width: 200,
              }}
            />
          )}

          <button className="theme-toggle-btn" onClick={() => setDark(d => !d)}>
            {dark ? '☀️ Light' : '🌙 Dark'}
          </button>

          {/* Profile dropdown */}
          <div className="dropdown">
            <button
              className="btn btn-ghost"
              onClick={() => setDropdown(o => !o)}
              style={{ fontWeight: 600, fontSize: 13 }}
            >
              👤 {user?.username} ▾
            </button>

            {dropdownOpen && (
              <>
                <div
                  style={{ position: 'fixed', inset: 0, zIndex: 99 }}
                  onClick={() => setDropdown(false)}
                />
                <div className="dropdown-menu open">
                  <button
                    className="dropdown-item"
                    onClick={() => { setDropdown(false); navigate('/change-password'); }}
                  >
                    🔑 Change Password
                  </button>
                  <button className="dropdown-item danger" onClick={handleLogout}>
                    ↩ Logout
                  </button>
                </div>
              </>
            )}
          </div>
        </nav>
      </header>

      {/* ── Tab content ── */}
      <main className="container">
        {activeTab === 'inventory' && <Inventory search={search} />}
        {activeTab === 'invoice'   && <CreateInvoice onSaved={() => setActiveTab('history')} />}
        {activeTab === 'history'   && <InvoiceHistory />}
        {activeTab === 'report'    && <SalesReport />}
      </main>

      <footer style={{
        maxWidth: 1100, margin: '6px auto 24px', padding: '12px 20px',
        color: 'var(--muted)', display: 'flex', justifyContent: 'space-between',
        fontSize: 12, borderTop: '1px solid var(--border)',
      }}>
        <span>© 2026 Invoicer Pro</span>
        <span>Offline-ready · SQLite · React</span>
      </footer>
    </>
  );
}
