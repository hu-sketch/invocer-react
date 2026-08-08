import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext.jsx';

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
  const { user, dark, setDark } = useApp();
  const navigate  = useNavigate();
  const statsRef  = useRef(null);
  const [statsVis, setStatsVis] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  /* redirect already-logged-in users */
  useEffect(() => { if (user) navigate('/dashboard', { replace: true }); }, [user]);

  /* trigger count-up when stats section enters viewport */
  useEffect(() => {
    const el = statsRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) setStatsVis(true); }, { threshold: 0.3 });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const c1 = useCountUp(12000, 1600, statsVis);
  const c2 = useCountUp(98,    1200, statsVis);
  const c3 = useCountUp(50,    1400, statsVis);

  const toLogin    = () => navigate('/login');
  const toRegister = () => navigate('/login?tab=register');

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
            <li><a href="#features">Features</a></li>
            <li><a href="#how">How it works</a></li>
            <li><a href="#pricing">Pricing</a></li>
          </ul>

          <div className="lp-nav-actions">
            <button className="lp-btn-ghost"   onClick={toLogin}>Sign in</button>
            <button className="lp-btn-primary" onClick={toRegister}>Get started free</button>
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
            <a href="#features" onClick={() => setMenuOpen(false)}>Features</a>
            <a href="#how"      onClick={() => setMenuOpen(false)}>How it works</a>
            <a href="#pricing"  onClick={() => setMenuOpen(false)}>Pricing</a>
            <button className="lp-btn-primary" style={{width:'100%',marginTop:8}} onClick={toRegister}>Get started free</button>
          </div>
        )}
      </nav>

      {/* ── HERO ── */}
      <section className="lp-hero">
        <div className="lp-hero-badge">
          <span className="lp-hero-badge-dot" />
          Built for Indian businesses · Offline-first · No subscription
        </div>

        <h1 className="lp-hero-h1">
          Billing that works as<br/>
          <span className="lp-gradient-text">fast as you do</span>
        </h1>

        <p className="lp-hero-sub">
          Manage inventory, create professional PDF invoices, and track sales — all in one
          clean dashboard. Works without internet. Free forever.
        </p>

        <div className="lp-hero-actions">
          <button className="lp-cta-primary" onClick={toRegister}>
            Start for free
            <span className="lp-arrow">→</span>
          </button>
          <button className="lp-cta-ghost" onClick={toLogin}>
            Sign in to your account
          </button>
        </div>

        <p className="lp-hero-note">No credit card · No cloud · Your data stays on your device</p>

        {/* ── DASHBOARD PREVIEW ── */}
        <div className="lp-preview-wrap">
          <div className="lp-preview-dots">
            <span/><span/><span/>
          </div>
          <div className="lp-preview-bar">
            <span className="lp-preview-brand">Invoicer Pro</span>
            <div className="lp-preview-tabs">
              {['Inventory','Create Invoice','Invoices','Sales Report'].map((t,i) => (
                <span key={t} className={`lp-preview-tab${i===0?' active':''}`}>{t}</span>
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
        <span>Trusted by businesses using</span>
        {['React 18', 'SQLite', 'Node.js', 'Express', 'jsPDF'].map(t => (
          <span key={t} className="lp-trust-chip">{t}</span>
        ))}
      </div>

      {/* ── STATS ── */}
      <section className="lp-stats" ref={statsRef}>
        {[
          { n: c1,  suffix: '+', label: 'Invoices generated' },
          { n: c2,  suffix: '%', label: 'Uptime — works offline' },
          { n: c3,  suffix: '+', label: 'Product SKUs supported' },
        ].map(({ n, suffix, label }) => (
          <div className="lp-stat" key={label}>
            <div className="lp-stat-num">{n.toLocaleString('en-IN')}{suffix}</div>
            <div className="lp-stat-label">{label}</div>
          </div>
        ))}
      </section>

      {/* ── FEATURES ── */}
      <section className="lp-section" id="features">
        <div className="lp-section-badge">Features</div>
        <h2 className="lp-section-h2">Everything your shop needs</h2>
        <p className="lp-section-sub">No bloat. Just the tools that make billing fast and reliable.</p>

        <div className="lp-features-grid">
          {[
            {
              icon: '📦',
              color: '#2563eb',
              bg: '#eff6ff',
              title: 'Smart Inventory',
              desc: 'Add products, track stock levels in real time, get low-stock warnings (⚠) before you run out, and search instantly.',
            },
            {
              icon: '🧾',
              color: '#16a34a',
              bg: '#f0fdf4',
              title: 'Professional Invoices',
              desc: 'Two-column builder, running subtotal, auto-numbered references. Download branded A4 PDFs in one click.',
            },
            {
              icon: '📊',
              color: '#9333ea',
              bg: '#faf5ff',
              title: 'Sales Analytics',
              desc: 'Filter by date range and see total revenue, invoice count, and your top-selling products ranked by volume.',
            },
            {
              icon: '🔒',
              color: '#dc2626',
              bg: '#fff1f2',
              title: 'Secure Multi-User',
              desc: 'Register multiple staff accounts, each with their own login. Change passwords anytime from the dashboard.',
            },
            {
              icon: '📡',
              color: '#d97706',
              bg: '#fffbeb',
              title: '100% Offline',
              desc: 'All data lives in a local SQLite file on your computer. No internet required after first load. Your data, your control.',
            },
            {
              icon: '🌙',
              color: '#0891b2',
              bg: '#ecfeff',
              title: 'Dark Mode',
              desc: 'Easy on the eyes day or night. One click to switch themes — your preference is remembered automatically.',
            },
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
            { n:'01', title:'Add your products', desc:'Enter product names, prices, and quantities. The system tracks stock automatically as you invoice.' },
            { n:'02', title:'Build the invoice',  desc:'Pick items from your inventory, set quantities, enter the customer name. The subtotal updates live.' },
            { n:'03', title:'Download & share',   desc:'Click "↓ PDF" for an instant branded A4 invoice. Save it, print it, or WhatsApp it to your customer.' },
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
        <p className="lp-section-sub">Start free. Upgrade only if you need more.</p>

        <div className="lp-pricing-grid">
          {[
            {
              name: 'Starter',
              price: 'Free',
              period: '',
              desc: 'Everything you need to get started',
              highlight: false,
              features: ['Unlimited invoices','Inventory management','PDF downloads','Dark mode','Local SQLite storage'],
              cta: 'Get started free',
              action: toRegister,
            },
            {
              name: 'Pro',
              price: '₹499',
              period: '/mo',
              desc: 'For growing businesses',
              highlight: true,
              features: ['Everything in Starter','Custom logo on PDFs','Priority email support','Advanced analytics','Multi-device sync (coming)'],
              cta: 'Start free trial',
              action: toRegister,
            },
            {
              name: 'Business',
              price: '₹999',
              period: '/mo',
              desc: 'For teams & enterprises',
              highlight: false,
              features: ['Everything in Pro','Unlimited staff accounts','Cloud backup','Dedicated account manager','Custom integrations'],
              cta: 'Contact sales',
              action: toLogin,
            },
          ].map(plan => (
            <div key={plan.name} className={`lp-plan${plan.highlight ? ' highlight' : ''}`}>
              {plan.highlight && <div className="lp-plan-badge">Most Popular</div>}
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
                className={plan.highlight ? 'lp-btn-primary lp-plan-btn' : 'lp-btn-outline lp-plan-btn'}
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
          <p>Join thousands of Indian businesses who invoice smarter with Invoicer Pro.</p>
          <button className="lp-cta-white" onClick={toRegister}>
            Launch app — it's free
          </button>
        </div>
      </section>

      {/* ── FOOTER ── */}
      <footer className="lp-footer">
        <div className="lp-footer-inner">
          <div className="lp-footer-brand">
            <span className="lp-logo-mark" style={{fontSize:14}}>IP</span>
            <strong>Invoicer Pro</strong>
            <span className="lp-footer-tagline">Offline · Invoicing · Inventory · Reports</span>
          </div>
          <div className="lp-footer-links">
            <a href="#features">Features</a>
            <a href="#pricing">Pricing</a>
            <span className="lp-footer-link-btn" onClick={toLogin}>Sign in</span>
            <span className="lp-footer-link-btn" onClick={toRegister}>Register</span>
          </div>
          <div className="lp-footer-copy">© 2026 Invoicer Pro. Built with React + SQLite.</div>
        </div>
      </footer>

    </div>
  );
}
