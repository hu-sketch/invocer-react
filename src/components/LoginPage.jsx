import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext.jsx';

const TABS = { LOGIN: 'login', REGISTER: 'register', FORGOT: 'forgot' };

function StrengthBar({ value }) {
  let score = 0;
  if (value.length >= 4)            score++;
  if (value.length >= 8)            score++;
  if (/[A-Z]/.test(value))         score++;
  if (/[0-9]/.test(value))         score++;
  if (/[^A-Za-z0-9]/.test(value))  score++;
  const colors = ['#ef4444','#f97316','#eab308','#22c55e','#16a34a'];
  const labels = ['Too short','Weak','Fair','Strong','Very strong'];
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ display:'flex', gap:4, marginBottom:4 }}>
        {[0,1,2,3,4].map(i => (
          <div key={i} style={{
            flex:1, height:3, borderRadius:2,
            background: i < score ? (colors[score-1]||'#ef4444') : 'var(--border)',
            transition:'background 0.25s',
          }} />
        ))}
      </div>
      {value && <span style={{ fontSize:11, color: score > 0 ? colors[score-1] : 'var(--muted)' }}>{labels[score-1]||labels[0]}</span>}
    </div>
  );
}

function Field({ label, id, type='text', value, onChange, placeholder, autoComplete, error, toggle, onToggle, showPwd }) {
  return (
    <div style={{ marginBottom: error ? 4 : 16 }}>
      {label && <label htmlFor={id} className="lp-form-label">{label}</label>}
      <div style={{ position:'relative' }}>
        <input id={id} type={toggle ? (showPwd ? 'text' : 'password') : type}
          value={value} onChange={e => onChange(e.target.value)}
          placeholder={placeholder} autoComplete={autoComplete}
          style={{ paddingRight: toggle ? 42 : 14, borderColor: error ? '#ef4444' : undefined }} />
        {toggle && <button type="button" className="pwd-toggle" onClick={onToggle} tabIndex={-1}>{showPwd?'🙈':'👁'}</button>}
      </div>
      {error && <p style={{ color:'#ef4444', fontSize:12, margin:'4px 0 8px' }}>{error}</p>}
    </div>
  );
}

export default function LoginPage() {
  const { login, register, dark, setDark } = useApp();
  const navigate   = useNavigate();
  const [params]   = useSearchParams();

  const [tab, setTab] = useState(params.get('tab') === 'register' ? TABS.REGISTER : TABS.LOGIN);

  const [lUser, setLUser]   = useState(''); const [lPass, setLPass]   = useState('');
  const [lShowP, setLShowP] = useState(false);
  const [lErr,  setLErr]    = useState({}); const [lLoad, setLLoad]   = useState(false);

  const [rName, setRName]   = useState(''); const [rPhone, setRPhone] = useState('');
  const [rUser, setRUser]   = useState(''); const [rPass,  setRPass]  = useState('');
  const [rShowP, setRShowP] = useState(false);
  const [rErr,  setRErr]    = useState({}); const [rOk,   setROk]    = useState(''); const [rLoad, setRLoad] = useState(false);

  const [fUser, setFUser]   = useState(''); const [fPass,  setFPass]  = useState('');
  const [fShowP, setFShowP] = useState(false);
  const [fErr,  setFErr]    = useState({}); const [fOk,   setFOk]    = useState(''); const [fLoad, setFLoad] = useState(false);

  function sw(t) { setTab(t); setLErr({}); setRErr({}); setFErr({}); setROk(''); setFOk(''); }

  async function doLogin(e) {
    e?.preventDefault();
    const errs = {};
    if (!lUser.trim()) errs.user = 'Username is required.';
    if (!lPass)        errs.pass = 'Password is required.';
    if (Object.keys(errs).length) { setLErr(errs); return; }
    setLErr({}); setLLoad(true);
    try { await login(lUser.trim(), lPass); navigate('/dashboard', { replace: true }); }
    catch (e) { setLErr({ global: e.message }); }
    finally    { setLLoad(false); }
  }

  async function doRegister(e) {
    e?.preventDefault();
    const errs = {};
    if (!rUser.trim()) errs.user = 'Username is required.';
    if (!rPass)        errs.pass = 'Password is required.';
    if (rPass && rPass.length < 4) errs.pass = 'Must be at least 4 characters.';
    if (rPhone && !/^\d{10}$/.test(rPhone)) errs.phone = 'Enter a valid 10-digit number.';
    if (Object.keys(errs).length) { setRErr(errs); return; }
    setRErr({}); setROk(''); setRLoad(true);
    try { await register(rUser.trim(), rPass, rName.trim(), rPhone.trim()); setROk('Account created! You can now sign in.'); setRUser(''); setRPass(''); setRName(''); setRPhone(''); }
    catch (e) { setRErr({ global: e.message }); }
    finally   { setRLoad(false); }
  }

  async function doForgot(e) {
    e?.preventDefault();
    const errs = {};
    if (!fUser.trim()) errs.user = 'Username is required.';
    if (!fPass)        errs.pass = 'New password is required.';
    if (fPass && fPass.length < 4) errs.pass = 'Must be at least 4 characters.';
    if (Object.keys(errs).length) { setFErr(errs); return; }
    setFErr({}); setFOk(''); setFLoad(true);
    try {
      const res  = await fetch('/api/auth/reset-password', { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ username:fUser.trim(), newPassword:fPass }) });
      const data = await res.json().catch(()=>({}));
      if (!res.ok) throw new Error(data.error||'Reset failed.');
      setFOk('Password reset! You can now sign in.'); setFUser(''); setFPass('');
    } catch(e) { setFErr({ global: e.message }); }
    finally   { setFLoad(false); }
  }

  const headlines = {
    [TABS.LOGIN]:    { h:'Welcome back',    p:'Sign in to your Invoicer Pro dashboard' },
    [TABS.REGISTER]: { h:'Create account',  p:'Set up your free account in seconds' },
    [TABS.FORGOT]:   { h:'Forgot password', p:'Enter your username and a new password' },
  };

  return (
    <div className="lp-login-root">

      {/* LEFT PANEL */}
      <div className="lp-login-left">
        <div className="lp-login-left-content">
          <div className="lp-login-brand" onClick={() => navigate('/')} style={{cursor:'pointer'}}>
            <span className="lp-logo-mark">IP</span>
            <span className="lp-login-brand-name">Invoicer Pro</span>
          </div>
          <div className="lp-login-hero-text">
            <h1>Your business,<br/>billed perfectly.</h1>
            <p>Professional invoices, smart inventory, and sales analytics — all offline, all yours.</p>
          </div>
          <ul className="lp-login-bullets">
            {[['🧾','PDF invoices in one click'],['📦','Real-time inventory tracking'],['📊','Date-filtered sales reports'],['📡','Works 100% offline']].map(([icon,text]) => (
              <li key={text}><span className="lp-login-bullet-icon">{icon}</span>{text}</li>
            ))}
          </ul>
          <div className="lp-login-testimonial">
            <p>"Invoicer Pro saves me an hour every day. My invoices look more professional than ever."</p>
            <div className="lp-login-testimonial-author">
              <div className="lp-login-avatar">RK</div>
              <div><strong>Ramesh Kumar</strong><span>Electronics Shop, Bengaluru</span></div>
            </div>
          </div>
        </div>
      </div>

      {/* RIGHT PANEL */}
      <div className="lp-login-right">
        <div className="lp-login-topbar">
          <button className="lp-theme-btn" onClick={() => setDark(d => !d)} title="Toggle theme">{dark?'☀️':'🌙'}</button>
        </div>

        <div className="lp-login-card">
          <div className="lp-login-tabs">
            <button className={tab===TABS.LOGIN?'active':''} onClick={()=>sw(TABS.LOGIN)}>Sign In</button>
            <button className={tab===TABS.REGISTER?'active':''} onClick={()=>sw(TABS.REGISTER)}>Register</button>
          </div>

          <h2 className="lp-login-title">{headlines[tab].h}</h2>
          <p  className="lp-login-sub">{headlines[tab].p}</p>

          {/* LOGIN */}
          {tab === TABS.LOGIN && (
            <form onSubmit={doLogin} noValidate>
              {lErr.global && <div className="lp-form-alert error">{lErr.global}</div>}
              <Field label="Username" id="lu" value={lUser} onChange={setLUser} placeholder="Enter username" autoComplete="username" error={lErr.user} />
              <Field label="Password" id="lp" value={lPass} onChange={setLPass} placeholder="Enter password" autoComplete="current-password" toggle onToggle={()=>setLShowP(s=>!s)} showPwd={lShowP} error={lErr.pass} />
              <button type="submit" className="lp-form-submit" disabled={lLoad}>{lLoad?<span className="lp-spinner"/>:'Sign in'}</button>
              <div style={{textAlign:'center',marginTop:16}}>
                <button type="button" className="lp-form-link" onClick={()=>sw(TABS.FORGOT)}>Forgot your password?</button>
              </div>
            </form>
          )}

          {/* REGISTER */}
          {tab === TABS.REGISTER && (
            <form onSubmit={doRegister} noValidate>
              {rErr.global && <div className="lp-form-alert error">{rErr.global}</div>}
              {rOk         && <div className="lp-form-alert success">{rOk}</div>}
              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12,marginBottom:16}}>
                <div>
                  <label className="lp-form-label">Full Name</label>
                  <input value={rName} onChange={e=>setRName(e.target.value)} placeholder="Your name" autoComplete="name" />
                </div>
                <div>
                  <label className="lp-form-label">Phone <span style={{color:'var(--muted)',fontWeight:400}}>(opt.)</span></label>
                  <input value={rPhone} onChange={e=>setRPhone(e.target.value)} placeholder="10-digit" maxLength={10} style={{borderColor:rErr.phone?'#ef4444':undefined}} />
                  {rErr.phone && <p style={{color:'#ef4444',fontSize:11,margin:'2px 0 0'}}>{rErr.phone}</p>}
                </div>
              </div>
              <Field label="Username" id="ru" value={rUser} onChange={setRUser} placeholder="Choose a username" autoComplete="username" error={rErr.user} />
              <Field label="Password" id="rp" value={rPass} onChange={setRPass} placeholder="Min 4 characters" autoComplete="new-password" toggle onToggle={()=>setRShowP(s=>!s)} showPwd={rShowP} error={rErr.pass} />
              {rPass && <StrengthBar value={rPass} />}
              <button type="submit" className="lp-form-submit" disabled={rLoad}>{rLoad?<span className="lp-spinner"/>:'Create account'}</button>
              <p style={{textAlign:'center',fontSize:12,color:'var(--muted)',marginTop:14}}>Your data stays on your device. No cloud.</p>
            </form>
          )}

          {/* FORGOT */}
          {tab === TABS.FORGOT && (
            <form onSubmit={doForgot} noValidate>
              {fErr.global && <div className="lp-form-alert error">{fErr.global}</div>}
              {fOk         && <div className="lp-form-alert success">{fOk}</div>}
              <Field label="Username" id="fu" value={fUser} onChange={setFUser} placeholder="Enter your username" autoComplete="username" error={fErr.user} />
              <Field label="New Password" id="fp" value={fPass} onChange={setFPass} placeholder="Min 4 characters" autoComplete="new-password" toggle onToggle={()=>setFShowP(s=>!s)} showPwd={fShowP} error={fErr.pass} />
              {fPass && <StrengthBar value={fPass} />}
              <button type="submit" className="lp-form-submit" disabled={fLoad}>{fLoad?<span className="lp-spinner"/>:'Reset password'}</button>
              <div style={{textAlign:'center',marginTop:16}}>
                <button type="button" className="lp-form-link" onClick={()=>sw(TABS.LOGIN)}>← Back to sign in</button>
              </div>
            </form>
          )}
        </div>

        <p className="lp-login-footer-note">© 2026 Invoicer Pro · <span className="lp-form-link" onClick={()=>navigate('/')}>Back to home</span></p>
      </div>
    </div>
  );
}
