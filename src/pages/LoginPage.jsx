import { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useLicense } from '../context/LicenseContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { PasswordInput } from '../components/ui/index.jsx';
import { api, upload } from '../lib/api.js';
import { describeLicense } from '../lib/license.js';
import { IS_DESKTOP, readLoginNotice, clearLoginNotice, restoreSummary } from '../lib/runtime.js';

export default function LoginPage() {
  const { login } = useAuth();
  const { license, refresh: refreshLicense } = useLicense();
  const { dark, setDark } = useUI();
  const navigate = useNavigate();
  const location = useLocation();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  // null = checking; true = brand-new install that needs its first admin.
  const [needsSetup, setNeedsSetup] = useState(null);
  // A one-off message, e.g. "Backup restored. Sign in with your existing username…".
  const [notice, setNotice] = useState(readLoginNotice);
  useEffect(() => { clearLoginNotice(); }, []);

  useEffect(() => {
    api('/auth/setup-status').then(r => setNeedsSetup(!!r.needs_setup)).catch(() => setNeedsSetup(false));
  }, []);

  // Plan reminder on the sign-in screen: only when there is something to say.
  const plan = describeLicense(license);
  const showPlan = plan && (license.locked || license.state === 'trial' || license.days_left <= 7);

  function onRestored(result) {
    setNotice(restoreSummary(result));
    setNeedsSetup(false);
    refreshLicense();
  }

  async function submit(e) {
    e.preventDefault();
    const errs = {};
    if (!username.trim()) errs.user = 'Username is required.';
    if (!password) errs.pass = 'Password is required.';
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setLoading(true);
    try {
      await login(username.trim(), password);
      const from = location.state?.from;
      navigate(from && from.startsWith('/app') ? from : '/app', { replace: true });
    } catch (err) {
      setErrors({ global: err.message });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="lp-login-root">
      {/* LEFT PANEL */}
      <div className="lp-login-left">
        <div className="lp-login-left-content">
          <Link to={IS_DESKTOP ? '/login' : '/'} className="lp-login-brand" style={{ textDecoration: 'none' }}>
            <span className="lp-logo-mark">IP</span>
            <span className="lp-login-brand-name">Invoicer Pro</span>
          </Link>
          <div className="lp-login-hero-text">
            <h1>Your business,<br />billed perfectly.</h1>
            <p>One workspace for your sales counter, your stockroom and your back office, with each role seeing only what it needs.</p>
          </div>
          <ul className="lp-login-bullets">
            {[
              ['🧾', 'Sales: GST invoices, payments, customers'],
              ['📦', 'Inventory: stock ledger, suppliers, purchase orders'],
              ['🛡', 'Admin: users & roles, settings, audit trail'],
              ['📡', 'Runs fully offline on your own machine'],
            ].map(([icon, text]) => (
              <li key={text}><span className="lp-login-bullet-icon">{icon}</span>{text}</li>
            ))}
          </ul>
        </div>
      </div>

      {/* RIGHT PANEL */}
      <div className="lp-login-right">
        <div className="lp-login-topbar">
          <button className="lp-theme-btn" onClick={() => setDark(d => !d)} title="Toggle theme" aria-label="Toggle theme">{dark ? '☀️' : '🌙'}</button>
        </div>

        {needsSetup ? <SetupCard trialDays={license?.trial_days ?? 7} onRestored={onRestored} /> : (
        <div className="lp-login-card">
          <h2 className="lp-login-title">Welcome back</h2>
          <p className="lp-login-sub">Sign in to your Invoicer Pro workspace</p>

          <form onSubmit={submit} noValidate>
            {notice && <div className="lp-form-alert success" role="status">{notice}</div>}
            {showPlan && (
              <div className={`login-plan tone-${plan.tone}`}>
                {license.locked ? `${plan.short}. Sign in to enter a voucher. Your data is safe.` : plan.short}
              </div>
            )}
            {errors.global && <div className="lp-form-alert error" role="alert">{errors.global}</div>}

            <div style={{ marginBottom: 16 }}>
              <label htmlFor="login-user" className="lp-form-label">Username</label>
              <input id="login-user" value={username} onChange={e => setUsername(e.target.value)}
                placeholder="Enter username" autoComplete="username" autoFocus
                className={errors.user ? 'invalid' : ''} />
              {errors.user && <p className="field-error">{errors.user}</p>}
            </div>

            <div style={{ marginBottom: 20 }}>
              <label htmlFor="login-pass" className="lp-form-label">Password</label>
              <PasswordInput id="login-pass" value={password} onChange={setPassword}
                placeholder="Enter password" autoComplete="current-password"
                className={errors.pass ? 'invalid' : ''} />
              {errors.pass && <p className="field-error">{errors.pass}</p>}
            </div>

            <button type="submit" className="lp-form-submit" disabled={loading}>
              {loading ? <span className="lp-spinner" /> : 'Sign in'}
            </button>
          </form>

          <div style={{ textAlign: 'center', marginTop: 16 }}>
            <button type="button" className="lp-form-link" onClick={() => setShowHelp(s => !s)}>
              Forgot your password or need an account?
            </button>
          </div>
          {showHelp && (
            <div className="alert alert-info" style={{ marginTop: 14, marginBottom: 0 }}>
              Accounts are created by your administrator. Ask them to reset your password
              from <strong>Administration → Users &amp; Roles</strong>.
            </div>
          )}
        </div>
        )}

        <p className="lp-login-footer-note">
          © {new Date().getFullYear()} Invoicer Pro
          {!IS_DESKTOP && <> · <Link to="/" className="lp-form-link">Back to home</Link></>}
        </p>
      </div>
    </div>
  );
}

/**
 * First launch of a fresh install: create the business + owner (admin) account,
 * or bring everything across from another computer by restoring a backup.
 */
function SetupCard({ trialDays, onRestored }) {
  const { adoptSession } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ company_name: '', name: '', username: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const fileInput = useRef(null);
  const set = (k) => (v) => setForm(f => ({ ...f, [k]: typeof v === 'string' ? v : v.target.value }));

  async function restore(file) {
    if (!file) return;
    setError('');
    setRestoring(true);
    try {
      onRestored(await upload('/auth/setup/restore', file));
    } catch (err) {
      setError(err.message);
      setRestoring(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.company_name.trim() || !form.name.trim() || !form.username.trim()) return setError('Please fill in all fields.');
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(form.username.trim())) return setError('Username must be 3–32 characters: letters, numbers, . _ -');
    if (form.password.length < 8 || !/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) {
      return setError('Password must be at least 8 characters with a letter and a number.');
    }
    if (form.password !== form.confirm) return setError('Passwords do not match.');
    setSaving(true);
    try {
      const { token, user } = await api('/auth/setup', {
        method: 'POST',
        body: { company_name: form.company_name.trim(), name: form.name.trim(), username: form.username.trim(), password: form.password },
      });
      await adoptSession(token, user);
      navigate('/app/admin/settings', { replace: true });
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <div className="lp-login-card">
      <h2 className="lp-login-title">Welcome to Invoicer Pro</h2>
      <p className="lp-login-sub">
        Let's set up your business. You'll be the administrator and can add staff afterwards.
        Your <strong>{trialDays}-day free trial</strong> starts now; no voucher is needed to begin.
      </p>
      <form onSubmit={submit} noValidate>
        {error && <div className="lp-form-alert error" role="alert">{error}</div>}
        <div style={{ marginBottom: 14 }}>
          <label htmlFor="setup-company" className="lp-form-label">Business name</label>
          <input id="setup-company" value={form.company_name} onChange={set('company_name')} placeholder="e.g. Sharma Electronics" autoFocus />
        </div>
        <div style={{ marginBottom: 14 }}>
          <label htmlFor="setup-name" className="lp-form-label">Your name</label>
          <input id="setup-name" value={form.name} onChange={set('name')} placeholder="Full name" autoComplete="name" />
        </div>
        <div style={{ marginBottom: 14 }}>
          <label htmlFor="setup-user" className="lp-form-label">Choose a username</label>
          <input id="setup-user" value={form.username} onChange={set('username')} placeholder="e.g. owner" autoComplete="username" />
        </div>
        <div style={{ marginBottom: 14 }}>
          <label htmlFor="setup-pass" className="lp-form-label">Password</label>
          <PasswordInput id="setup-pass" value={form.password} onChange={set('password')} placeholder="At least 8 characters, with a number" autoComplete="new-password" showStrength />
        </div>
        <div style={{ marginBottom: 20 }}>
          <label htmlFor="setup-confirm" className="lp-form-label">Confirm password</label>
          <PasswordInput id="setup-confirm" value={form.confirm} onChange={set('confirm')} placeholder="Re-enter password" autoComplete="new-password" />
        </div>
        <button type="submit" className="lp-form-submit" disabled={saving || restoring}>
          {saving ? <span className="lp-spinner" /> : 'Create my workspace'}
        </button>
      </form>

      <div className="setup-restore">
        <div className="strong small">Already using Invoicer Pro on another computer?</div>
        <p className="small muted">
          Bring your data and your plan across. On the old computer open <strong>Settings → Data &amp; backup</strong>,
          download a backup, copy that file here and choose it below.
        </p>
        <input ref={fileInput} type="file" accept=".db" hidden aria-label="Backup file"
          onChange={e => restore(e.target.files?.[0])} />
        <button type="button" className="btn btn-block" disabled={saving || restoring} onClick={() => fileInput.current?.click()}>
          {restoring ? 'Restoring your data…' : 'Restore from a backup file'}
        </button>
      </div>
    </div>
  );
}
