/**
 * Building blocks shared by the lock screen, the Subscription page and the app shell:
 * the App ID box, "how to get a voucher", the voucher form and the reminder banner.
 */
import { useId, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLicense } from '../../context/LicenseContext.jsx';
import { useUI } from '../../context/UIContext.jsx';
import { fmtDate } from '../../lib/format.js';
import { copyText, describeLicense, requestMessage, whatsappLink } from '../../lib/license.js';

/** Length of a voucher code without dashes (see backend/voucher-codec.js). */
const VOUCHER_LENGTH = 135;

/** The code a shop sends to the seller, with a copy button. */
export function AppIdBox({ license }) {
  const { toast } = useUI();
  async function copy() {
    const ok = await copyText(license.app_id);
    toast(ok ? 'App ID copied.' : 'Could not copy. Please type the App ID as shown.', ok ? 'success' : 'error');
  }
  return (
    <div className="app-id">
      <code aria-label="App ID">{license.app_id}</code>
      <button type="button" className="btn" onClick={copy}>Copy</button>
    </div>
  );
}

/** Who to contact and how: WhatsApp button, a ready-made message, seller details, prices. */
export function GetVoucher({ license }) {
  const { settings } = useAuth();
  const { toast } = useUI();
  const seller = license.vendor || {};
  const whatsapp = whatsappLink(license, settings.company_name);

  async function copyMessage() {
    const ok = await copyText(requestMessage(license, settings.company_name));
    toast(ok ? 'Message copied. Paste it in WhatsApp, SMS or email.' : 'Could not copy the message.', ok ? 'success' : 'error');
  }

  const details = [
    ['Seller', seller.name], ['Phone', seller.phone], ['Email', seller.email], ['UPI', seller.upi],
  ].filter(([, value]) => value);

  return (
    <div className="get-voucher">
      <div className="get-voucher-actions">
        {whatsapp && (
          <a className="btn btn-success" href={whatsapp} target="_blank" rel="noreferrer">Send on WhatsApp</a>
        )}
        <button type="button" className="btn" onClick={copyMessage}>Copy a message to send</button>
      </div>

      {details.length > 0 ? (
        <dl className="kv small mt-2">
          {details.map(([label, value]) => (
            <span key={label} style={{ display: 'contents' }}>
              <dt>{label}</dt>
              <dd className={label === 'UPI' ? 'mono' : undefined}>{value}</dd>
            </span>
          ))}
        </dl>
      ) : (
        <p className="small muted mt-1">Contact the person who sold or installed Invoicer Pro for you.</p>
      )}

      {seller.plans?.length > 0 && (
        <ul className="plan-list">
          {seller.plans.map(p => (
            <li key={p.name}><span>{p.name}</span><span className="strong">{p.price}</span></li>
          ))}
        </ul>
      )}
      {seller.note && <p className="small muted mt-1">{seller.note}</p>}
    </div>
  );
}

/** Paste a voucher, press Activate. */
export function VoucherForm({ onActivated, autoFocus = false }) {
  const { redeem } = useLicense();
  const { toast } = useUI();
  const id = useId();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const typed = code.replace(/[^0-9a-z]/gi, '').length;

  async function submit(e) {
    e.preventDefault();
    if (!typed) { setError('Paste or type your voucher code first.'); return; }
    setBusy(true);
    setError('');
    try {
      const result = await redeem(code);
      setCode('');
      toast(`${result.message} Valid until ${fmtDate(result.license.expires_at)}.`, 'success');
      onActivated?.(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <label htmlFor={id} className="field-label">Voucher code</label>
      <textarea
        id={id} className="voucher-input" rows={3} value={code} autoFocus={autoFocus}
        onChange={e => { setCode(e.target.value); setError(''); }}
        placeholder="Paste the code your seller sent you"
        spellCheck={false} autoCapitalize="characters" autoCorrect="off" autoComplete="off"
      />
      <div className="row-between mt-1">
        <span className="tiny muted">
          {typed ? `${typed} of ${VOUCHER_LENGTH} characters` : 'Spaces, dashes and line breaks do not matter.'}
        </span>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Checking…' : 'Activate'}</button>
      </div>
    </form>
  );
}

const HIDE_KEY = 'invoicer_banner_hidden';
const readHidden = () => { try { return sessionStorage.getItem(HIDE_KEY); } catch { return null; } };

/**
 * Reminder strip under the top bar: during the trial, in the last week of a paid plan,
 * and when the computer's clock looks wrong. Owners see it early; staff only when it
 * is nearly time. It can be hidden for the day until the last three days.
 */
export function LicenseBanner() {
  const { license } = useLicense();
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [hidden, setHidden] = useState(readHidden);
  if (!license || license.locked || license.state === 'setup') return null;

  const isAdmin = user.role === 'admin';

  if (license.clock_warning) {
    return (
      <div className="lic-banner amber no-print" role="status">
        <span className="lic-banner-text">
          <strong>Please check the date on this computer.</strong> It seems to have been changed. Make sure the date and time in Windows are correct, so invoices are dated properly.
        </span>
      </div>
    );
  }

  const urgent = license.days_left <= 3;
  const due = license.state === 'trial' || license.days_left <= 7;
  if (!due || !(isAdmin || urgent)) return null;
  if (pathname === '/app/admin/subscription') return null; // that page already says it all

  const today = `${license.expires_at}|${license.days_left}`;
  if (!urgent && hidden === today) return null;

  const info = describeLicense(license);
  const hide = () => {
    try { sessionStorage.setItem(HIDE_KEY, today); } catch { /* ignore */ }
    setHidden(today);
  };

  return (
    <div className={`lic-banner ${info.tone} no-print`} role="status">
      <span className="lic-banner-text">
        <strong>{info.title}.</strong>{' '}
        {license.state === 'trial'
          ? `You can use everything until ${info.until}. Enter a voucher any time to carry on after that.`
          : `It runs until ${info.until}. Renew early and the new time is added on top.`}
        {!isAdmin && ' Please tell the owner.'}
      </span>
      {isAdmin && (
        <Link to="/app/admin/subscription" className="btn btn-sm">
          {license.state === 'trial' ? 'Enter voucher' : 'Renew'}
        </Link>
      )}
      {!urgent && (
        <button type="button" className="lic-banner-close" onClick={hide} aria-label="Hide until tomorrow" title="Hide until tomorrow">×</button>
      )}
    </div>
  );
}
