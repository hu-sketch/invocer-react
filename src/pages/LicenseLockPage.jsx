import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useLicense } from '../context/LicenseContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { AppIdBox, GetVoucher, VoucherForm } from '../components/license/LicenseParts.jsx';
import { download } from '../lib/api.js';
import { fmtDate } from '../lib/format.js';
import { describeLicense } from '../lib/license.js';

/**
 * Shown instead of the app when the free trial or the paid plan has run out.
 * Only the screens are blocked: the data is untouched, an administrator can still
 * download a backup, and entering a voucher brings everything straight back.
 */
export default function LicenseLockPage() {
  const { user, settings, logout } = useAuth();
  const { license } = useLicense();
  const { dark, setDark, toast } = useUI();
  const navigate = useNavigate();
  const [downloading, setDownloading] = useState(false);
  const info = describeLicense(license);

  const lead = license.tampered
    ? 'The subscription details on this computer were changed or damaged, so the app has to be activated again with a voucher.'
    : license.paid
      ? `Your ${license.plan_label} plan ended on ${fmtDate(license.expires_at)}. Enter a new voucher to carry on.`
      : 'We hope you liked Invoicer Pro. To keep using it, get a voucher from your seller and enter it below.';

  async function backup() {
    setDownloading(true);
    try {
      await download('/backup', 'invoicer-backup.db');
      toast('Backup downloaded.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setDownloading(false);
    }
  }

  async function signOut() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="lock-screen">
      <header className="lock-top">
        <div className="lock-brand">
          <span className="logo-mark">IP</span>
          <span className="truncate">{settings.company_name || 'Invoicer Pro'}</span>
        </div>
        <button className="btn btn-ghost btn-icon" onClick={() => setDark(d => !d)} title="Toggle theme" aria-label="Toggle theme">
          {dark ? '☀️' : '🌙'}
        </button>
      </header>

      <main className="card lock-card">
        <div className="lock-head">
          <div className="lock-icon" aria-hidden="true">🔒</div>
          <h1>{info.title}</h1>
          <p className="muted">{lead}</p>
        </div>

        <div className="alert alert-success">
          <strong>Your data is safe.</strong> Nothing has been deleted. As soon as a voucher is entered, your
          invoices, stock, customers and users are all here exactly as you left them.
        </div>
        {license.clock_warning && (
          <div className="alert alert-warning">
            The date on this computer seems to have been changed. Make sure the date and time in Windows are correct
            before entering a voucher. If they are already correct and a voucher is refused, tell your seller.
          </div>
        )}

        <ol className="steps">
          <li>
            <div>
              <div className="step-title">Send your App ID to your seller</div>
              <p className="small muted mb-1">It tells the seller which shop and computer the voucher is for.</p>
              <AppIdBox license={license} />
              <GetVoucher license={license} />
            </div>
          </li>
          <li>
            <div>
              <div className="step-title">Enter the voucher code you get back</div>
              <VoucherForm autoFocus />
            </div>
          </li>
        </ol>
      </main>

      <footer className="lock-foot">
        <span>Signed in as {user.name || user.username}</span>
        {user.role === 'admin' && (
          <button type="button" className="link-btn" onClick={backup} disabled={downloading}>
            {downloading ? 'Preparing…' : 'Download a backup of my data'}
          </button>
        )}
        <button type="button" className="link-btn" onClick={signOut}>Sign out</button>
      </footer>
    </div>
  );
}
