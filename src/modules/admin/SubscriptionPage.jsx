import { Link } from 'react-router-dom';
import { PageHeader, Card, Badge, AsyncBlock, EmptyState, Loading } from '../../components/ui/index.jsx';
import { AppIdBox, GetVoucher, VoucherForm } from '../../components/license/LicenseParts.jsx';
import { useLicense } from '../../context/LicenseContext.jsx';
import { useApi } from '../../hooks/useApi.js';
import { fmtDate, fmtDateTime } from '../../lib/format.js';
import { describeLicense } from '../../lib/license.js';

/** Plan status, voucher activation and the list of vouchers already used. */
export default function SubscriptionPage() {
  const { license } = useLicense();
  const history = useApi('/license/history');

  if (!license || license.state === 'setup') return <Loading />;
  const info = describeLicense(license);
  const isTrial = license.state === 'trial';
  // Trial meter: how much of the free period is left (a longer, extended trial just fills the bar).
  const trialLeft = Math.min(license.days_left / Math.max(license.trial_days, 1), 1);

  return (
    <>
      <PageHeader title="Subscription" subtitle="Your plan, voucher activation and renewals." />

      <div className="grid-main-side">
        <div className="stack">
          <Card>
            <div className="lic-hero">
              <div style={{ minWidth: 0 }}>
                <Badge color={info.tone}>{info.badge}</Badge>
                <div className="lic-hero-title">{info.title}</div>
                <div className="muted small">
                  {isTrial
                    ? `Everything is unlocked until ${info.until}. Enter a voucher any time to carry on after that.`
                    : `Valid until ${info.until}. Renew whenever you like: new time is added on top of what is left.`}
                </div>
              </div>
              <div className={`lic-days tone-${info.tone}`}>
                <div className="lic-days-num">{license.days_left > 0 ? license.days_left : 'Today'}</div>
                <div className="lic-days-label">
                  {license.days_left > 1 ? 'days left' : license.days_left === 1 ? 'day left' : 'is the last day'}
                </div>
              </div>
            </div>
            {isTrial && (
              <div className="lic-meter" role="img" aria-label={`${license.days_left} of ${license.trial_days} trial days left`}>
                <div style={{ width: `${Math.max(trialLeft * 100, 4)}%` }} />
              </div>
            )}
          </Card>

          <Card title={isTrial ? 'Activate with a voucher' : 'Renew with a voucher'}
            subtitle="Your seller gives you a voucher code after payment (cash or online).">
            <VoucherForm onActivated={history.reload} />
          </Card>

          <Card title="Vouchers used" flush>
            <AsyncBlock loading={history.loading} error={history.error} onRetry={history.reload}>
              {history.data?.length ? (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr><th>Entered</th><th>Plan</th><th>Added</th><th>Valid until</th><th>By</th></tr>
                    </thead>
                    <tbody>
                      {history.data.map(v => (
                        <tr key={v.serial}>
                          <td className="nowrap">{fmtDateTime(v.redeemed_at)}</td>
                          <td><span className="cell-title">{v.plan_label}</span></td>
                          <td>{v.kind === 'until' ? 'set by seller' : `+ ${v.adds}`}</td>
                          <td className="nowrap">{fmtDate(v.expires_after)}</td>
                          <td>{v.redeemed_by || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState icon="🎟" title="No vouchers yet"
                  message={isTrial ? 'You are on the free trial. Vouchers you enter will be listed here.' : 'Vouchers you enter will be listed here.'} />
              )}
            </AsyncBlock>
          </Card>
        </div>

        <div className="stack">
          <Card title="Your App ID" subtitle="Send this to your seller to get a voucher.">
            <AppIdBox license={license} />
            <GetVoucher license={license} />
          </Card>

          <Card title="How it works">
            <ol className="steps compact">
              <li><div>Send your <strong>App ID</strong> to your seller and pay for the plan you want.</div></li>
              <li><div>The seller sends you a <strong>voucher code</strong>.</div></li>
              <li><div>Paste it on this page and press <strong>Activate</strong>.</div></li>
            </ol>
            <hr className="divider" />
            <ul className="tick-list small">
              <li>Your data is never deleted when a plan ends. The app only waits for a voucher.</li>
              <li>Each voucher works once, and only in this shop.</li>
              <li>
                Changing computer? Your plan moves with your data:
                see <Link to="/app/admin/settings">Settings → Data &amp; backup</Link>.
              </li>
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
