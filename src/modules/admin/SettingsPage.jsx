import { useEffect, useMemo, useRef, useState } from 'react';
import { PageHeader, Card, Field, AsyncBlock } from '../../components/ui/index.jsx';
import { useApi } from '../../hooks/useApi.js';
import { api, download, upload } from '../../lib/api.js';
import { fmtRelative } from '../../lib/format.js';
import { setLoginNotice, restoreSummary } from '../../lib/runtime.js';
import { useUI } from '../../context/UIContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';

/** Keys the API accepts on PUT /settings (see backend/routes/admin.js). */
const EDITABLE = [
  'company_name', 'company_tagline', 'company_address', 'company_phone', 'company_email', 'company_gstin',
  'currency_symbol', 'invoice_prefix', 'invoice_next_no', 'po_prefix', 'default_tax_rate', 'invoice_footer',
  'max_discount_pct', 'session_hours',
];
const TAX_RATES = ['0', '5', '12', '18', '28'];

const docNumber = (prefix, n) => `${prefix || ''}${String(Math.max(parseInt(n, 10) || 1, 1)).padStart(4, '0')}`;

export default function SettingsPage() {
  const { applySettings, logout } = useAuth();
  const { toast, confirm } = useUI();
  const { data, loading, error, reload, setData } = useApi('/settings');
  const backups = useApi('/backup/info');

  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const restoreInput = useRef(null);

  useEffect(() => { if (data) setForm(data); }, [data]);

  const changed = useMemo(() => {
    if (!form || !data) return [];
    return EDITABLE.filter(k => String(form[k] ?? '') !== String(data[k] ?? ''));
  }, [form, data]);
  const dirty = changed.length > 0;

  // Warn before leaving the page with unsaved changes.
  useEffect(() => {
    if (!dirty) return undefined;
    const handler = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  async function save(e) {
    e?.preventDefault();
    if (!dirty) return;
    setSaving(true);
    setServerError('');
    try {
      const body = Object.fromEntries(changed.map(k => [k, form[k]]));
      const result = await api('/settings', { method: 'PUT', body });
      setData(result);
      applySettings(result);
      toast('Settings saved.', 'success');
    } catch (err) {
      setServerError(err.message);
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  function reset() {
    setForm(data);
    setServerError('');
  }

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

  async function restore(file) {
    if (restoreInput.current) restoreInput.current.value = '';
    if (!file) return;
    const ok = await confirm({
      title: 'Replace all data with this backup?',
      message: `Everything in the app now (invoices, stock, customers, users, settings) will be replaced by "${file.name}". `
        + 'A safety copy of the current data is saved first, and everyone will have to sign in again.',
      confirmText: 'Replace with backup',
      danger: true,
    });
    if (!ok) return;
    setRestoring(true);
    try {
      const result = await upload('/restore', file);
      // The backup brought its own users and sessions: go back to the sign-in screen.
      setLoginNotice(restoreSummary(result));
      await logout();
    } catch (err) {
      toast(err.message, 'error');
      setRestoring(false);
    }
  }

  const actions = (
    <>
      {dirty && <span className="small muted">{changed.length} unsaved change{changed.length > 1 ? 's' : ''}</span>}
      <button type="button" className="btn" onClick={reset} disabled={!dirty || saving}>Discard</button>
      <button type="submit" form="settings-form" className="btn btn-primary" disabled={!dirty || saving}>
        {saving ? 'Saving…' : 'Save changes'}
      </button>
    </>
  );

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Company details, invoicing and tax defaults, and staff policies."
        actions={actions}
      />

      <AsyncBlock loading={loading || !form} error={error} onRetry={reload}>
        {form && (
          <form id="settings-form" onSubmit={save} noValidate>
            {serverError && <div className="alert alert-error" role="alert">{serverError}</div>}

            <div className="grid-main-side">
              <div className="stack">
                <Card title="Company profile" subtitle="Printed on invoices and purchase orders.">
                  <div className="form-grid">
                    <Field label="Company name">
                      <input value={form.company_name || ''} onChange={set('company_name')} required aria-label="Company name" />
                    </Field>
                    <Field label="Tagline">
                      <input value={form.company_tagline || ''} onChange={set('company_tagline')} aria-label="Tagline" />
                    </Field>
                    <Field label="Address" className="span-2">
                      <textarea rows={3} value={form.company_address || ''} onChange={set('company_address')} aria-label="Address" />
                    </Field>
                    <Field label="Phone">
                      <input type="tel" value={form.company_phone || ''} onChange={set('company_phone')} aria-label="Company phone" />
                    </Field>
                    <Field label="Email">
                      <input type="email" value={form.company_email || ''} onChange={set('company_email')} aria-label="Company email" />
                    </Field>
                    <Field label="GSTIN" hint="15 characters. Leave blank if not GST-registered.">
                      <input value={form.company_gstin || ''} maxLength={15} className="mono"
                        onChange={e => setForm(f => ({ ...f, company_gstin: e.target.value.toUpperCase() }))} aria-label="GSTIN" />
                    </Field>
                  </div>
                </Card>

                <Card title="Invoicing & tax" subtitle="Numbering and defaults for new documents.">
                  <div className="form-grid">
                    <Field label="Currency symbol">
                      <input value={form.currency_symbol || ''} maxLength={4} onChange={set('currency_symbol')} aria-label="Currency symbol" />
                    </Field>
                    <Field label="Default GST rate for new products">
                      <select value={String(form.default_tax_rate ?? '')} onChange={set('default_tax_rate')} aria-label="Default GST rate">
                        {!TAX_RATES.includes(String(form.default_tax_rate)) && (
                          <option value={form.default_tax_rate}>{form.default_tax_rate}%</option>
                        )}
                        {TAX_RATES.map(r => <option key={r} value={r}>{r}%</option>)}
                      </select>
                    </Field>
                    <Field label="Invoice prefix">
                      <input value={form.invoice_prefix || ''} maxLength={10} onChange={set('invoice_prefix')} aria-label="Invoice prefix" />
                    </Field>
                    <Field label="Next invoice number"
                      hint={<>Next invoice will be <span className="mono strong">{docNumber(form.invoice_prefix, form.invoice_next_no)}</span></>}>
                      <input type="number" min="1" step="1" value={form.invoice_next_no || ''} onChange={set('invoice_next_no')} aria-label="Next invoice number" />
                    </Field>
                    <Field label="Purchase order prefix">
                      <input value={form.po_prefix || ''} maxLength={10} onChange={set('po_prefix')} aria-label="Purchase order prefix" />
                    </Field>
                    <Field label="Next purchase order number" hint="Assigned automatically.">
                      <input value={docNumber(form.po_prefix, form.po_next_no)} readOnly disabled className="mono" aria-label="Next purchase order number" />
                    </Field>
                    <Field label="Invoice footer" className="span-2" hint="Shown at the bottom of every invoice PDF.">
                      <input value={form.invoice_footer || ''} maxLength={200} onChange={set('invoice_footer')} aria-label="Invoice footer" />
                    </Field>
                  </div>
                </Card>

                <Card title="Policies" subtitle="Limits that apply to staff accounts.">
                  <div className="form-grid">
                    <Field label="Max discount sales staff can give" hint="Administrators are not limited.">
                      <div className="input-group">
                        <input type="number" min="0" max="100" step="0.5" value={form.max_discount_pct ?? ''} onChange={set('max_discount_pct')} aria-label="Max discount percent" />
                        <span className="addon">%</span>
                      </div>
                    </Field>
                    <Field label="Session length" hint="Users must sign in again after this long (1–720 hours).">
                      <div className="input-group">
                        <input type="number" min="1" max="720" step="1" value={form.session_hours ?? ''} onChange={set('session_hours')} aria-label="Session length in hours" />
                        <span className="addon">hours</span>
                      </div>
                    </Field>
                  </div>
                </Card>
              </div>

              <div className="stack">
                <Card title="Data & backup">
                  <p className="small muted" style={{ lineHeight: 1.6 }}>
                    Everything (invoices, stock, customers, users and your subscription) is stored on this computer.
                    Download a backup regularly and keep a copy somewhere else, such as a pen drive.
                  </p>
                  <button type="button" className="btn btn-primary btn-block mt-2" onClick={backup} disabled={downloading || restoring}>
                    {downloading ? 'Preparing…' : '⬇ Download backup'}
                  </button>
                  {backups.data && (
                    <p className="tiny muted mt-1" style={{ lineHeight: 1.5 }}>
                      {backups.data.last_auto_at
                        ? `Automatic daily backup: last made ${fmtRelative(backups.data.last_auto_at)}.`
                        : 'An automatic backup is made once a day.'}
                      {' '}The last {backups.data.auto_keep} days are kept in <span className="mono path">{backups.data.folder}</span>
                    </p>
                  )}

                  <hr className="divider" />
                  <div className="small" style={{ lineHeight: 1.6 }}>
                    <div className="strong mb-1">Moving to a new computer</div>
                    <ol style={{ paddingLeft: 18 }} className="muted">
                      <li>Download a backup here and copy the file to the new computer.</li>
                      <li>Install Invoicer Pro there.</li>
                      <li>On its first screen choose <strong>Restore from a backup file</strong>.</li>
                    </ol>
                    <p className="muted mt-1">Your data, users and remaining subscription all move with the file.</p>
                  </div>

                  <hr className="divider" />
                  <div className="small" style={{ lineHeight: 1.6 }}>
                    <div className="strong mb-1">Restore a backup on this computer</div>
                    <p className="muted">
                      Replaces everything in the app with a backup file. A safety copy of the current data is kept, and paid time is never lost.
                    </p>
                    <input ref={restoreInput} type="file" accept=".db" hidden aria-label="Backup file to restore"
                      onChange={e => restore(e.target.files?.[0])} />
                    <button type="button" className="btn btn-danger btn-block mt-1" disabled={restoring || downloading}
                      onClick={() => restoreInput.current?.click()}>
                      {restoring ? 'Restoring…' : 'Restore from a backup file…'}
                    </button>
                  </div>
                </Card>

                <Card title="Preview">
                  <dl className="kv small">
                    <dt>Company</dt><dd>{form.company_name || '—'}</dd>
                    <dt>Next invoice</dt><dd className="mono">{docNumber(form.invoice_prefix, form.invoice_next_no)}</dd>
                    <dt>Next PO</dt><dd className="mono">{docNumber(form.po_prefix, form.po_next_no)}</dd>
                    <dt>Sample price</dt><dd>{form.currency_symbol}1,250.00</dd>
                    <dt>Default GST</dt><dd>{form.default_tax_rate}%</dd>
                  </dl>
                </Card>
              </div>
            </div>

            {dirty && (
              <div className="card no-print" style={{
                position: 'sticky', bottom: 16, marginTop: 16, display: 'flex', alignItems: 'center',
                justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', boxShadow: 'var(--shadow-md)',
              }}>
                <span className="small">You have unsaved changes.</span>
                <div className="row">{actions}</div>
              </div>
            )}
          </form>
        )}
      </AsyncBlock>
    </>
  );
}
