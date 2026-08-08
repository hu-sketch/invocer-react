import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext.jsx';

export default function ChangePasswordPage() {
  const { changePassword, dark, setDark, toast } = useApp();
  const navigate = useNavigate();

  const [oldPwd,     setOldPwd]     = useState('');
  const [newPwd,     setNewPwd]     = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [msg,        setMsg]        = useState({ text: '', ok: false });
  const [loading,    setLoading]    = useState(false);
  const [showOld,    setShowOld]    = useState(false);
  const [showNew,    setShowNew]    = useState(false);
  const [showConf,   setShowConf]   = useState(false);

  function strength(val) {
    let s = 0;
    if (val.length >= 4)           s++;
    if (val.length >= 8)           s++;
    if (/[A-Z]/.test(val))        s++;
    if (/[0-9]/.test(val))        s++;
    if (/[^A-Za-z0-9]/.test(val)) s++;
    const colors = ['#ef4444','#f97316','#eab308','#22c55e','#16a34a'];
    const widths = ['20%','40%','60%','80%','100%'];
    return { color: val ? (colors[s-1]||'#ef4444') : 'transparent', width: val ? (widths[s-1]||'10%') : '0%' };
  }

  async function handleSubmit(e) {
    e?.preventDefault();
    setMsg({ text: '', ok: false });

    if (!oldPwd || !newPwd || !confirmPwd) { setMsg({ text: 'All fields are required.', ok: false }); return; }
    if (newPwd.length < 4)                 { setMsg({ text: 'New password must be at least 4 characters.', ok: false }); return; }
    if (newPwd !== confirmPwd)             { setMsg({ text: 'New passwords do not match.', ok: false }); return; }

    setLoading(true);
    try {
      await changePassword(oldPwd, newPwd);
      setMsg({ text: 'Password updated successfully!', ok: true });
      toast('Password updated.', 'success');
      setOldPwd(''); setNewPwd(''); setConfirmPwd('');
    } catch (err) {
      setMsg({ text: err.message, ok: false });
    } finally {
      setLoading(false);
    }
  }

  function onKey(e) { if (e.key === 'Enter') handleSubmit(e); }

  const pw = strength(newPwd);

  return (
    <div className="auth-page">
      <header className="auth-header">
        <div className="brand">Invoicer Pro</div>
        <div className="flex-row">
          <button className="btn" onClick={() => navigate(-1)} style={{ fontSize: 13 }}>← Back to Dashboard</button>
          <button className="theme-toggle-btn" onClick={() => setDark(d => !d)}>
            {dark ? '☀️ Light' : '🌙 Dark'}
          </button>
        </div>
      </header>

      <div className="auth-body">
        <div className="auth-card">
          <h2>Change Password</h2>
          <p>Update your account security</p>

          {msg.text && <span className={`msg ${msg.ok ? 'msg-success' : 'msg-error'}`}>{msg.text}</span>}

          <label htmlFor="oldPwd">Current Password</label>
          <div className="input-wrap" style={{ marginBottom: 14 }}>
            <input id="oldPwd" type={showOld ? 'text' : 'password'} value={oldPwd}
              onChange={e => setOldPwd(e.target.value)} onKeyDown={onKey}
              placeholder="Enter current password" autoComplete="current-password"
              style={{ paddingRight: 40 }} />
            <button className="pwd-toggle" type="button" onClick={() => setShowOld(s => !s)}>
              {showOld ? '🙈' : '👁'}
            </button>
          </div>

          <label htmlFor="newPwd">New Password</label>
          <div className="input-wrap" style={{ marginBottom: 6 }}>
            <input id="newPwd" type={showNew ? 'text' : 'password'} value={newPwd}
              onChange={e => setNewPwd(e.target.value)} onKeyDown={onKey}
              placeholder="Minimum 4 characters" autoComplete="new-password"
              style={{ paddingRight: 40 }} />
            <button className="pwd-toggle" type="button" onClick={() => setShowNew(s => !s)}>
              {showNew ? '🙈' : '👁'}
            </button>
          </div>

          {/* Strength bar */}
          <div className="strength-bar" style={{ marginBottom: 14 }}>
            <div className="strength-fill" style={{ width: pw.width, background: pw.color }} />
          </div>

          <label htmlFor="confirmPwd">Confirm New Password</label>
          <div className="input-wrap" style={{ marginBottom: 18 }}>
            <input id="confirmPwd" type={showConf ? 'text' : 'password'} value={confirmPwd}
              onChange={e => setConfirmPwd(e.target.value)} onKeyDown={onKey}
              placeholder="Re-enter new password" autoComplete="new-password"
              style={{ paddingRight: 40 }} />
            <button className="pwd-toggle" type="button" onClick={() => setShowConf(s => !s)}>
              {showConf ? '🙈' : '👁'}
            </button>
          </div>

          <button className="btn btn-primary" style={{ width: '100%', padding: '11px' }}
            onClick={handleSubmit} disabled={loading}>
            {loading ? 'Updating…' : 'Update Password'}
          </button>
        </div>
      </div>

      <footer style={{ textAlign: 'center', fontSize: 12, color: 'var(--muted)', padding: '14px', borderTop: '1px solid var(--border)' }}>
        © 2026 Invoicer Pro
      </footer>
    </div>
  );
}
