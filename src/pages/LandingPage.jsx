import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useUI } from '../context/UIContext.jsx';
import { useLicense } from '../context/LicenseContext.jsx';

/* ── tiny hook: animate a number from 0 to target ── */
function useCountUp(target, duration = 1400, active = false) {
  const [val, setVal] = useState(0);
  useEffect(() => {
    if (!active) return;
    let start = null;
    const step = ts => {
      if (!start) start = ts;
      const p = Math.min((ts - start) / duration, 1);
      setVal(Math.floor(p * target));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, [target, duration, active]);
  return val;
}

export default function LandingPage() {
  const { dark, setDark } = useUI();
  const navigate  = useNavigate();
  const statsRef  = useRef(null);
  const [statsVis, setStatsVis] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  /* trigger count-up when stats section enters viewport */
  useEffect(() => {
    const el = statsRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) setStatsVis(true); }, { threshold: 0.3 });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const c1 = useCountUp(3,   900,  statsVis);
  const c2 = useCountUp(100, 1200, statsVis);
  const c3 = useCountUp(5,   900,  statsVis);

  const toLogin    = () => navigate('/login');

  // Plans: a free trial, then prepaid time. Prices come from backend/vendor.config.js.
  const { license } = useLicense();
  const trialDays = license?.trial_days ?? 7;
  const priceOf = (name) => license?.vendor?.plans?.find(p => p.name.toLowerCase() === name)?.price || '';
  
  return (
    <div className="lp-root">

      {/* ── NAV ── */}
      <nav className="lp-nav">
        <div className="lp-nav-inner">
          <span className="lp-logo" onClick={() => window.scrollTo({top:0,behavior:'smooth'})}>
            <span className="lp-logo-mark">IP</span>
            Invoicer Pro
          </span>

          {/* Desktop links */}
          <ul className="lp-nav-links">
            <li><a href="#modules">Modules</a></li>
            <li><a href="#how">How it works</a></li>
            <li><a href="#pricing">Pricing</a></li>
          </ul>

          <div className="lp-nav-actions">
            <button className="lp-btn-ghost"   onClick={toLogin}>Sign in</button>
            <button className="lp-btn-primary" onClick={toLogin}>Open the app</button>
            <button className="lp-theme-btn" onClick={() => setDark(d => !d)} title="Toggle theme">
              {dark ? '☀️' : '🌙'}
            </button>
          </div>

          {/* Mobile hamburger */}
          <button className="lp-hamburger" onClick={() => setMenuOpen(o => !o)}>
            {menuOpen ? '✕' : '☰'}
          </button>
        </div>

        {menuOpen && (
          <div className="lp-mobile-menu">
            <a href="#modules" onClick={() => setMenuOpen(false)}>Modules</a>
            <a href="#how"      onClick={() => setMenuOpen(false)}>How it works</a>
            <a href="#pricing"  onClick={() => setMenuOpen(false)}>Pricing</a>
            <button className="lp-btn-primary" style={{width:'100%',marginTop:8}} onClick={toLogin}>Open the app</button>
          </div>
        )}
      </nav>

      {/* ── HERO ── */}
      <section className="lp-hero">
        <div className="lp-hero-badge">
          <span className="lp-hero-badge-dot" />
          Built for Indian businesses · GST-ready · Role-based teams
        </div>

        <h1 className="lp-hero-h1">
          Billing that works as<br/>
          <span className="lp-gradient-text">fast as you do</span>
        </h1>

        <p className="lp-hero-sub">
          Separate workspaces for your sales counter, stockroom and back office. GST invoices,
          payments, purchase orders and a full audit trail, running on your own machine.
        </p>

        <div className="lp-hero-actions">
          <button className="lp-cta-primary" onClick={toLogin}>
            Sign in to your workspace
            <span className="lp-arrow">→</span>
          </button>
          <a className="lp-cta-ghost" href="#modules" style={{ textDecoration: 'none' }}>
            Explore the modules
          </a>
        </div>

        <p className="lp-hero-note">No cloud · Your data stays on your device · Daily backups in one click</p>

        {/* ── DASHBOARD PREVIEW ── */}
        <div className="lp-preview-wrap">
          <div className="lp-preview-dots">
            <span/><span/><span/>
          </div>
          <div className="lp-preview-bar">
            <span className="lp-preview-brand">Invoicer Pro</span>
            <div className="lp-preview-tabs">
              {['Dashboard','Invoices','Products','Users & Roles'].map((t,i) => (
                <span key={t} className={`lp-preview-tab${i===2?' active':''}`}>{t}</span>
              ))}
            </div>
          </div>

          {/* mock table */}
          <div className="lp-preview-body">
            <div className="lp-mock-form">
              <div className="lp-mock-input wide" />
              <div className="lp-mock-input" />
              <div className="lp-mock-input narrow" />
              <div className="lp-mock-btn" />
            </div>
            <div className="lp-mock-table">
              <div className="lp-mock-thead">
                {['ITEM','PRICE (₹)','QTY','ACTIONS'].map(h => <span key={h}>{h}</span>)}
              </div>
              {[
                ['iPhone 17 Pro',    '₹1,34,900', 8,  'green'],
                ['Galaxy S25 Ultra', '₹1,29,999', 2,  'amber'],
                ['MacBook Air M4',   '₹1,09,900', 5,  'green'],
                ['AirPods Pro 3',    '₹26,900',   0,  'red'  ],
                ['iPad Pro 13"',     '₹1,19,900', 12, 'green'],
              ].map(([name, price, qty, status]) => (
                <div className="lp-mock-row" key={name}>
                  <span className="lp-mock-name">{name}</span>
                  <span className="lp-mock-price">{price}</span>
                  <span className={`lp-mock-badge ${status}`}>
                    {status === 'red' ? 'Out of Stock' : qty + (status === 'amber' ? ' ⚠' : '')}
                  </span>
                  <span className="lp-mock-actions">
                    <span className="lp-mock-edit">Edit</span>
                    <span className="lp-mock-del">Delete</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── LOGOS / TRUST BAR ── */}
      <div className="lp-trust">
        <span>Built with</span>
        {['React 18', 'SQLite', 'Node.js', 'Express', 'jsPDF'].map(t => (
          <span key={t} className="lp-trust-chip">{t}</span>
        ))}
      </div>

      {/* ── STATS ── */}
      <section className="lp-stats" ref={statsRef}>
        {[
          { n: c1,  suffix: '',  label: 'Role-based workspaces' },
          { n: c2,  suffix: '%', label: 'Offline-capable' },
          { n: c3,  suffix: '',  label: 'Payment methods tracked' },
        ].map(({ n, suffix, label }) => (
          <div className="lp-stat" key={label}>
            <div className="lp-stat-num">{n.toLocaleString('en-IN')}{suffix}</div>
            <div className="lp-stat-label">{label}</div>
          </div>
        ))}
      </section>

      {/* ── FEATURES ── */}
      <section className="lp-section" id="modules">
        <div className="lp-section-badge">Modules</div>
        <h2 className="lp-section-h2">One app, three workspaces</h2>
        <p className="lp-section-sub">Each team member signs in to the tools their role needs, and nothing more.</p>

        <div className="lp-features-grid">
          {[
            { icon: '🧾', color: '#2563eb', bg: '#eff6ff', title: 'Sales module',
              desc: 'Fast point-of-sale billing with GST, discounts and part payments. Customer ledger, outstanding balances, and per-salesperson reports.' },
            { icon: '📦', color: '#16a34a', bg: '#f0fdf4', title: 'Inventory module',
              desc: 'Products with SKUs and reorder levels, a complete stock ledger, adjustments with reasons, suppliers, and purchase orders that restock on receipt.' },
            { icon: '🛡', color: '#9333ea', bg: '#faf5ff', title: 'Admin module',
              desc: 'Create staff accounts and assign roles, set company and tax details, control discount limits, and review every action in the audit log.' },
            { icon: '📄', color: '#d97706', bg: '#fffbeb', title: 'Professional documents',
              desc: 'Branded tax-invoice and purchase-order PDFs with your GSTIN, GST breakdown, payment status and custom footer.' },
            { icon: '🔒', color: '#dc2626', bg: '#fff1f2', title: 'Secure by design',
              desc: 'Hashed passwords, expiring sessions, login lockout, and server-side permission checks on every request.' },
            { icon: '📡', color: '#0891b2', bg: '#ecfeff', title: 'Offline & yours',
              desc: 'Everything lives in a local SQLite file on your computer. Download a full backup from the admin panel any time.' },
          ].map(f => (
            <div className="lp-feature-card" key={f.title}>
              <div className="lp-feature-icon" style={{ background: f.bg, color: f.color }}>
                {f.icon}
              </div>
              <h3 className="lp-feature-title">{f.title}</h3>
              <p className="lp-feature-desc">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── HOW IT WORKS ── */}
      <section className="lp-how" id="how">
        <div className="lp-section-badge">How it works</div>
        <h2 className="lp-section-h2">Up and running in 3 steps</h2>

        <div className="lp-steps">
          {[
            { n:'01', title:'Admin sets up the team', desc:'Enter your company and GST details, then create accounts for your sales and stockroom staff.' },
            { n:'02', title:'Inventory stocks up',  desc:'Add products, raise purchase orders to suppliers, and receive them. Stock updates automatically.' },
            { n:'03', title:'Sales bills customers', desc:'Scan or search products, take payment by cash, UPI or card, and download a branded GST invoice.' },
          ].map((s, i) => (
            <div className="lp-step" key={s.n}>
              <div className="lp-step-num">{s.n}</div>
              {i < 2 && <div className="lp-step-line" />}
              <h3 className="lp-step-title">{s.title}</h3>
              <p className="lp-step-desc">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── PRICING ── */}
      <section className="lp-section" id="pricing">
        <div className="lp-section-badge">Pricing</div>
        <h2 className="lp-section-h2">Simple, honest pricing</h2>
        <p className="lp-section-sub">Try everything free for {trialDays} days. After that, pay by the month or by the year.</p>

        <div className="lp-pricing-grid">
          {[
            {
              name: 'Free trial',
              price: 'Free',
              period: ` / ${trialDays} days`,
              desc: 'See if it fits your shop before you pay',
              features: ['Every feature unlocked', 'No voucher or card needed', 'Sales, inventory and admin modules', 'Unlimited invoices and staff accounts', 'Keep all your data when you subscribe'],
              cta: 'Start free trial',
              action: toLogin,
            },
            {
              name: 'Monthly',
              price: priceOf('monthly') || 'Ask us',
              period: priceOf('monthly') ? ' / month' : '',
              desc: 'Pay as you go',
              features: ['Everything in the trial', 'Pay by cash or online', 'Activate with a voucher code', 'Renew early: unused days are kept', 'Your data is never deleted'],
              cta: 'Get started',
              action: toLogin,
            },
            {
              name: 'Yearly',
              price: priceOf('yearly') || 'Ask us',
              period: priceOf('yearly') ? ' / year' : '',
              desc: 'One voucher for 12 months',
              badge: 'Best value',
              features: ['Everything in Monthly', 'A full year without interruptions', 'Daily automatic backups', 'Move to a new computer any time', 'Works fully offline'],
              cta: 'Get started',
              action: toLogin,
            },
          ].map(plan => (
            <div key={plan.name} className={`lp-plan${plan.badge ? ' highlight' : ''}`}>
              {plan.badge && <div className="lp-plan-badge">{plan.badge}</div>}
              <div className="lp-plan-name">{plan.name}</div>
              <div className="lp-plan-price">
                {plan.price}
                {plan.period && <span className="lp-plan-period">{plan.period}</span>}
              </div>
              <div className="lp-plan-desc">{plan.desc}</div>
              <ul className="lp-plan-features">
                {plan.features.map(f => <li key={f}><span className="lp-check">✓</span>{f}</li>)}
              </ul>
              <button
                className={plan.badge ? 'lp-btn-primary lp-plan-btn' : 'lp-btn-outline lp-plan-btn'}
                onClick={plan.action}
              >
                {plan.cta}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* ── CTA BANNER ── */}
      <section className="lp-cta-banner">
        <div className="lp-cta-banner-inner">
          <h2>Ready to simplify your billing?</h2>
          <p>Give every person on your team the right tools, and keep your data on your own machine.</p>
          <button className="lp-cta-white" onClick={toLogin}>
            Launch the app
          </button>
        </div>
      </section>

      {/* ── FOOTER ── */}
      <footer className="lp-footer">
        <div className="lp-footer-inner">
          <div className="lp-footer-brand">
            <span className="lp-logo-mark" style={{fontSize:14}}>IP</span>
            <strong>Invoicer Pro</strong>
            <span className="lp-footer-tagline">Sales · Inventory · Administration</span>
          </div>
          <div className="lp-footer-links">
            <a href="#modules">Modules</a>
            <a href="#pricing">Pricing</a>
            <span className="lp-footer-link-btn" onClick={toLogin}>Sign in</span>
          </div>
          <div className="lp-footer-copy">© 2026 Invoicer Pro. Built with React + SQLite.</div>
        </div>
      </footer>

    </div>
  );
}
