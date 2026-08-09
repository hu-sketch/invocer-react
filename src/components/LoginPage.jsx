import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext.jsx';

const TABS = { LOGIN: 'login', REGISTER: 'register', FORGOT: 'forgot' };
const OTP_LENGTH = 6;
const RESEND_COOLDOWN = 30; // seconds

function OtpInput({ value, onChange, error }) {
  const refs = useRef([]);

  function handleChange(i, v) {
    if (v.length > 1) v = v.slice(-1);
    if (v && !/^\d$/.test(v)) return;
    const next = [...value];
    next[i] = v;
    onChange(next);
    if (v && i < OTP_LENGTH - 1) refs.current[i + 1]?.focus();
  }

  function handleKey(i, e) {
    if (e.key === 'Backspace' && !value[i] && i > 0) {
      refs.current[i - 1]?.focus();
    }
  }

  function handlePaste(e) {
    e.preventDefault();
    const text = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (!text) return;
    const next = Array(OTP_LENGTH).fill('');
    text.split('').forEach((c, i) => { next[i] = c; });
    onChange(next);
    refs.current[Math.min(text.length, OTP_LENGTH - 1)]?.focus();
  }

  return (
    <div>
      <div style={{ display:'flex', gap:8, justifyContent:'center', marginBottom: error ? 4 : 16 }}>
        {Array.from({ length: OTP_LENGTH }).map((_, i) => (
          <input
            key={i}
            ref={el => refs.current[i] = el}
            type="text" inputMode="numeric" maxLength={1}
            value={value[i] || ''}
            onChange={e => handleChange(i, e.target.value)}
            onKeyDown={e => handleKey(i, e)}
            onPaste={i === 0 ? handlePaste : undefined}
            autoFocus={i === 0}
            style={{
              width: 44, height: 52, textAlign:'center', fontSize:20, fontWeight:700,
              borderRadius:10, border: `2px solid ${error ? '#ef4444' : value[i] ? 'var(--accent)' : 'var(--border)'}`,
              background:'var(--card)', color:'var(--text)',
              outline:'none', transition:'border-color 0.2s, box-shadow 0.2s',
              boxShadow: value[i] ? '0 0 0 3px rgba(99,102,241,0.12)' : 'none',
              caretColor:'var(--accent)',
            }}
            onFocus={e => { e.target.style.borderColor = 'var(--accent)'; e.target.style.boxShadow = '0 0 0 3px rgba(99,102,241,0.18)'; }}
            onBlur={e => { e.target.style.borderColor = error ? '#ef4444' : value[i] ? 'var(--accent)' : 'var(--border)'; e.target.style.boxShadow = value[i] ? '0 0 0 3px rgba(99,102,241,0.12)' : 'none'; }}
          />
        ))}
      </div>
      {error && <p style={{ color:'#ef4444', fontSize:12, margin:'4px 0 8px', textAlign:'center' }}>{error}</p>}
    </div>
  );
}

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
  const { login, register, sendOtp, verifyOtp, forgotSendOtp, resetPassword, dark, setDark } = useApp();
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

  // OTP state
  const [rStep, setRStep]         = useState(1); // 1 = details, 2 = verify OTP
  const [otpDigits, setOtpDigits] = useState(Array(OTP_LENGTH).fill(''));
  const [otpToken, setOtpToken]   = useState('');
  const [countdown, setCountdown] = useState(0);

  const [fUser, setFUser]   = useState(''); const [fPass,  setFPass]  = useState('');
  const [fPhone, setFPhone] = useState('');
  const [fShowP, setFShowP] = useState(false);
  const [fErr,  setFErr]    = useState({}); const [fOk,   setFOk]    = useState(''); const [fLoad, setFLoad] = useState(false);

  // Forgot password OTP state
  const [fStep, setFStep]             = useState(1);
  const [fOtpDigits, setFOtpDigits]   = useState(Array(OTP_LENGTH).fill(''));
  const [fCountdown, setFCountdown]   = useState(0);

  // Countdown timer for OTP resend (shared for register & forgot)
  useEffect(() => {
    if (countdown <= 0) return;
    const t = setTimeout(() => setCountdown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [countdown]);

  useEffect(() => {
    if (fCountdown <= 0) return;
    const t = setTimeout(() => setFCountdown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [fCountdown]);

  function sw(t) { setTab(t); setLErr({}); setRErr({}); setFErr({}); setROk(''); setFOk(''); setRStep(1); setOtpDigits(Array(OTP_LENGTH).fill('')); setOtpToken(''); setCountdown(0); setFStep(1); setFOtpDigits(Array(OTP_LENGTH).fill('')); setFCountdown(0); }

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

  // Step 1: Validate details and send OTP
  async function doSendOtp(e) {
    e?.preventDefault();
    const errs = {};
    if (!rUser.trim()) errs.user = 'Username is required.';
    if (!rPass)        errs.pass = 'Password is required.';
    if (rPass && rPass.length < 4) errs.pass = 'Must be at least 4 characters.';
    if (!rPhone || !/^\d{10}$/.test(rPhone)) errs.phone = 'A valid 10-digit phone number is required.';
    if (Object.keys(errs).length) { setRErr(errs); return; }
    setRErr({}); setRLoad(true);
    try {
      await sendOtp(rPhone.trim());
      setRStep(2);
      setCountdown(RESEND_COOLDOWN);
      setOtpDigits(Array(OTP_LENGTH).fill(''));
    }
    catch (e) { setRErr({ global: e.message }); }
    finally   { setRLoad(false); }
  }

  // Resend OTP
  async function doResendOtp() {
    setRErr({}); setRLoad(true);
    try {
      await sendOtp(rPhone.trim());
      setCountdown(RESEND_COOLDOWN);
      setOtpDigits(Array(OTP_LENGTH).fill(''));
    }
    catch (e) { setRErr({ global: e.message }); }
    finally   { setRLoad(false); }
  }

  // Step 2: Verify OTP and create account
  async function doVerifyAndRegister(e) {
    e?.preventDefault();
    const otp = otpDigits.join('');
    if (otp.length < OTP_LENGTH) { setRErr({ otp: 'Please enter the full 6-digit OTP.' }); return; }
    setRErr({}); setRLoad(true);
    try {
      const verifyResult = await verifyOtp(rPhone.trim(), otp);
      const token = verifyResult.otpToken;
      await register(rUser.trim(), rPass, rName.trim(), rPhone.trim(), token);
      setROk('Account created! You can now sign in.');
      setRUser(''); setRPass(''); setRName(''); setRPhone('');
      setRStep(1); setOtpDigits(Array(OTP_LENGTH).fill('')); setOtpToken('');
    }
    catch (e) { setRErr({ global: e.message }); }
    finally   { setRLoad(false); }
  }

  // Forgot Step 1: Validate and send OTP
  async function doForgotSendOtp(e) {
    e?.preventDefault();
    const errs = {};
    if (!fUser.trim()) errs.user = 'Username is required.';
    if (!fPhone || !/^\d{10}$/.test(fPhone)) errs.phone = 'Enter your registered 10-digit phone number.';
    if (!fPass)        errs.pass = 'New password is required.';
    if (fPass && fPass.length < 4) errs.pass = 'Must be at least 4 characters.';
    if (Object.keys(errs).length) { setFErr(errs); return; }
    setFErr({}); setFOk(''); setFLoad(true);
    try {
      await forgotSendOtp(fUser.trim(), fPhone.trim());
      setFStep(2);
      setFCountdown(RESEND_COOLDOWN);
      setFOtpDigits(Array(OTP_LENGTH).fill(''));
    }
    catch (e) { setFErr({ global: e.message }); }
    finally   { setFLoad(false); }
  }

  // Forgot: Resend OTP
  async function doForgotResendOtp() {
    setFErr({}); setFLoad(true);
    try {
      await forgotSendOtp(fUser.trim(), fPhone.trim());
      setFCountdown(RESEND_COOLDOWN);
      setFOtpDigits(Array(OTP_LENGTH).fill(''));
    }
    catch (e) { setFErr({ global: e.message }); }
    finally   { setFLoad(false); }
  }

  // Forgot Step 2: Verify OTP and reset password
  async function doForgotVerify(e) {
    e?.preventDefault();
    const otp = fOtpDigits.join('');
    if (otp.length < OTP_LENGTH) { setFErr({ otp: 'Please enter the full 6-digit OTP.' }); return; }
    setFErr({}); setFLoad(true);
    try {
      const verifyResult = await verifyOtp(fPhone.trim(), otp);
      const token = verifyResult.otpToken;
      await resetPassword(fUser.trim(), fPass, fPhone.trim(), token);
      setFOk('Password reset! You can now sign in.');
      setFUser(''); setFPass(''); setFPhone('');
      setFStep(1); setFOtpDigits(Array(OTP_LENGTH).fill(''));
    }
    catch (e) { setFErr({ global: e.message }); }
    finally   { setFLoad(false); }
  }

  const headlines = {
    [TABS.LOGIN]:    { h:'Welcome back',    p:'Sign in to your Invoicer Pro dashboard' },
    [TABS.REGISTER]: { h:'Create account',  p:'Set up your free account in seconds' },
    [TABS.FORGOT]:   { h:'Forgot password', p:'Verify your phone to reset your password' },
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
          {tab === TABS.REGISTER && rStep === 1 && (
            <form onSubmit={doSendOtp} noValidate>
              {rErr.global && <div className="lp-form-alert error">{rErr.global}</div>}
              {rOk         && <div className="lp-form-alert success">{rOk}</div>}
              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12,marginBottom:16}}>
                <div>
                  <label className="lp-form-label">Full Name</label>
                  <input value={rName} onChange={e=>setRName(e.target.value)} placeholder="Your name" autoComplete="name" />
                </div>
                <div>
                  <label className="lp-form-label">Phone <span style={{color:'#ef4444',fontWeight:600}}>*</span></label>
                  <input value={rPhone} onChange={e=>setRPhone(e.target.value.replace(/\D/g,''))} placeholder="10-digit mobile" maxLength={10} inputMode="numeric" style={{borderColor:rErr.phone?'#ef4444':undefined}} />
                  {rErr.phone && <p style={{color:'#ef4444',fontSize:11,margin:'2px 0 0'}}>{rErr.phone}</p>}
                </div>
              </div>
              <Field label="Username" id="ru" value={rUser} onChange={setRUser} placeholder="Choose a username" autoComplete="username" error={rErr.user} />
              <Field label="Password" id="rp" value={rPass} onChange={setRPass} placeholder="Min 4 characters" autoComplete="new-password" toggle onToggle={()=>setRShowP(s=>!s)} showPwd={rShowP} error={rErr.pass} />
              {rPass && <StrengthBar value={rPass} />}
              <button type="submit" className="lp-form-submit" disabled={rLoad}>{rLoad?<span className="lp-spinner"/>:'Send OTP & Continue'}</button>
              <p style={{textAlign:'center',fontSize:12,color:'var(--muted)',marginTop:14}}>We'll send a verification code to your phone.</p>
            </form>
          )}

          {/* REGISTER - STEP 2: OTP VERIFY */}
          {tab === TABS.REGISTER && rStep === 2 && (
            <form onSubmit={doVerifyAndRegister} noValidate>
              {rErr.global && <div className="lp-form-alert error">{rErr.global}</div>}
              {rOk         && <div className="lp-form-alert success">{rOk}</div>}

              <div style={{textAlign:'center', marginBottom:20}}>
                <div style={{fontSize:40, marginBottom:8}}>📱</div>
                <p style={{color:'var(--text)', fontSize:14, marginBottom:4}}>Enter the 6-digit code sent to</p>
                <p style={{color:'var(--accent)', fontWeight:700, fontSize:16, letterSpacing:1}}>+91 {rPhone.slice(0,5)} {rPhone.slice(5)}</p>
              </div>

              <OtpInput value={otpDigits} onChange={setOtpDigits} error={rErr.otp} />

              <button type="submit" className="lp-form-submit" disabled={rLoad} style={{marginTop:8}}>
                {rLoad ? <span className="lp-spinner"/> : 'Verify & Create Account'}
              </button>

              <div style={{textAlign:'center', marginTop:16, display:'flex', flexDirection:'column', gap:8, alignItems:'center'}}>
                {countdown > 0 ? (
                  <span style={{fontSize:13, color:'var(--muted)'}}>Resend OTP in <strong style={{color:'var(--accent)'}}>{countdown}s</strong></span>
                ) : (
                  <button type="button" className="lp-form-link" onClick={doResendOtp} disabled={rLoad}>Resend OTP</button>
                )}
                <button type="button" className="lp-form-link" onClick={() => { setRStep(1); setRErr({}); setOtpDigits(Array(OTP_LENGTH).fill('')); }}>← Change details</button>
              </div>
            </form>
          )}

          {/* FORGOT - STEP 1 */}
          {tab === TABS.FORGOT && fStep === 1 && (
            <form onSubmit={doForgotSendOtp} noValidate>
              {fErr.global && <div className="lp-form-alert error">{fErr.global}</div>}
              {fOk         && <div className="lp-form-alert success">{fOk}</div>}
              <Field label="Username" id="fu" value={fUser} onChange={setFUser} placeholder="Enter your username" autoComplete="username" error={fErr.user} />
              <div style={{ marginBottom: fErr.phone ? 4 : 16 }}>
                <label className="lp-form-label">Registered Phone <span style={{color:'#ef4444',fontWeight:600}}>*</span></label>
                <input value={fPhone} onChange={e=>setFPhone(e.target.value.replace(/\D/g,''))} placeholder="10-digit mobile" maxLength={10} inputMode="numeric" style={{borderColor:fErr.phone?'#ef4444':undefined}} />
                {fErr.phone && <p style={{color:'#ef4444',fontSize:12,margin:'4px 0 8px'}}>{fErr.phone}</p>}
              </div>
              <Field label="New Password" id="fp" value={fPass} onChange={setFPass} placeholder="Min 4 characters" autoComplete="new-password" toggle onToggle={()=>setFShowP(s=>!s)} showPwd={fShowP} error={fErr.pass} />
              {fPass && <StrengthBar value={fPass} />}
              <button type="submit" className="lp-form-submit" disabled={fLoad}>{fLoad?<span className="lp-spinner"/>:'Send OTP & Continue'}</button>
              <div style={{textAlign:'center',marginTop:16}}>
                <button type="button" className="lp-form-link" onClick={()=>sw(TABS.LOGIN)}>← Back to sign in</button>
              </div>
            </form>
          )}

          {/* FORGOT - STEP 2: OTP VERIFY */}
          {tab === TABS.FORGOT && fStep === 2 && (
            <form onSubmit={doForgotVerify} noValidate>
              {fErr.global && <div className="lp-form-alert error">{fErr.global}</div>}
              {fOk         && <div className="lp-form-alert success">{fOk}</div>}

              <div style={{textAlign:'center', marginBottom:20}}>
                <div style={{fontSize:40, marginBottom:8}}>🔐</div>
                <p style={{color:'var(--text)', fontSize:14, marginBottom:4}}>Enter the 6-digit code sent to</p>
                <p style={{color:'var(--accent)', fontWeight:700, fontSize:16, letterSpacing:1}}>+91 {fPhone.slice(0,5)} {fPhone.slice(5)}</p>
              </div>

              <OtpInput value={fOtpDigits} onChange={setFOtpDigits} error={fErr.otp} />

              <button type="submit" className="lp-form-submit" disabled={fLoad} style={{marginTop:8}}>
                {fLoad ? <span className="lp-spinner"/> : 'Verify & Reset Password'}
              </button>

              <div style={{textAlign:'center', marginTop:16, display:'flex', flexDirection:'column', gap:8, alignItems:'center'}}>
                {fCountdown > 0 ? (
                  <span style={{fontSize:13, color:'var(--muted)'}}>Resend OTP in <strong style={{color:'var(--accent)'}}>{fCountdown}s</strong></span>
                ) : (
                  <button type="button" className="lp-form-link" onClick={doForgotResendOtp} disabled={fLoad}>Resend OTP</button>
                )}
                <button type="button" className="lp-form-link" onClick={() => { setFStep(1); setFErr({}); setFOtpDigits(Array(OTP_LENGTH).fill('')); }}>← Change details</button>
              </div>
            </form>
          )}
        </div>

        <p className="lp-login-footer-note">© 2026 Invoicer Pro · <span className="lp-form-link" onClick={()=>navigate('/')}>Back to home</span></p>
      </div>
    </div>
  );
}
