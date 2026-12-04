import { useMemo, useState } from 'react';
import {
  PageHeader, Card, StatCard, Modal, Field, SearchInput, RoleBadge, Badge,
  PasswordInput, AsyncBlock, EmptyState,
} from '../../components/ui/index.jsx';
import { useApi } from '../../hooks/useApi.js';
import { api } from '../../lib/api.js';
import { useUI } from '../../context/UIContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { ROLE_LABELS, ROLE_DESCRIPTIONS } from '../../lib/nav.js';
import { fmtDateTime, fmtRelative, initials } from '../../lib/format.js';

const ROLES = ['admin', 'sales', 'inventory'];
const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/;

/** Mirrors backend/security.js passwordProblem. */
function passwordProblem(pw) {
  if (!pw || pw.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password must contain at least one letter and one number.';
  return null;
}

/** Random, policy-compliant password (no look-alike characters). */
function generatePassword(length = 14) {
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const symbols = '!@#$%*?-';
  const all = lower + upper + digits + symbols;
  const rand = (n) => {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] % n;
  };
  const pick = (set) => set[rand(set.length)];
  const chars = [pick(lower), pick(upper), pick(digits), pick(symbols)];
  while (chars.length < length) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// ── Password field with Generate + Copy ─────────────────────────────────────
function PasswordWithGenerator({ value, onChange, id, error }) {
  const { toast } = useUI();
  return (
    <Field label="Password" error={error} hint="At least 8 characters, with a letter and a number.">
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <PasswordInput id={id} value={value} onChange={onChange} showStrength autoComplete="new-password"
            className={error ? 'invalid' : ''} aria-label="Password" />
        </div>
        <button type="button" className="btn" onClick={() => onChange(generatePassword())}>Generate</button>
        <button type="button" className="btn" disabled={!value}
          onClick={async () => toast(await copyText(value) ? 'Password copied to clipboard.' : 'Could not copy. Select and copy it manually.', 'info')}>
          Copy
        </button>
      </div>
    </Field>
  );
}

// ── Role radio cards ────────────────────────────────────────────────────────
function RolePicker({ value, onChange, disabled }) {
  return (
    <div role="radiogroup" aria-label="Role" className="stack" style={{ gap: 8 }}>
      {ROLES.map(r => {
        const selected = value === r;
        return (
          <label key={r}
            style={{
              display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 12px', margin: 0,
              border: `1px solid ${selected ? 'var(--primary)' : 'var(--border)'}`,
              background: selected ? 'var(--primary-light)' : 'var(--card)',
              borderRadius: 'var(--radius-sm)', cursor: disabled ? 'not-allowed' : 'pointer',
              opacity: disabled && !selected ? 0.55 : 1, fontWeight: 400,
            }}>
            <input type="radio" name="role" value={r} checked={selected} disabled={disabled}
              onChange={() => onChange(r)} style={{ marginTop: 3 }} />
            <span>
              <span className="row" style={{ gap: 6 }}><strong>{ROLE_LABELS[r]}</strong><RoleBadge role={r} /></span>
              <span className="small muted" style={{ display: 'block', marginTop: 2 }}>{ROLE_DESCRIPTIONS[r]}</span>
            </span>
          </label>
        );
      })}
    </div>
  );
}

// ── Add user ────────────────────────────────────────────────────────────────
function AddUserModal({ onClose, onSaved }) {
  const { toast } = useUI();
  const [form, setForm] = useState({ name: '', username: '', email: '', phone: '', role: 'sales', password: generatePassword() });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (v) => setForm(f => ({ ...f, [k]: v?.target ? v.target.value : v }));

  async function submit() {
    const errs = {};
    if (!form.name.trim()) errs.name = 'Full name is required.';
    if (!USERNAME_RE.test(form.username.trim())) errs.username = 'Use 3–32 characters: letters, numbers, . _ -';
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errs.email = 'Enter a valid email address.';
    const pw = passwordProblem(form.password);
    if (pw) errs.password = pw;
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setSaving(true);
    setServerError('');
    try {
      const u = await api('/users', { method: 'POST', body: { ...form, username: form.username.trim(), name: form.name.trim() } });
      toast(`User ${u.username} created.`, 'success');
      onSaved(u, form.password);
    } catch (e) {
      setServerError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="Add user" size="lg" onClose={onClose} as="form" onSubmit={submit}
      footer={<>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Creating…' : 'Create user'}</button>
      </>}>
      {serverError && <div className="alert alert-error" role="alert">{serverError}</div>}
      <div className="form-grid">
        <Field label="Full name" error={errors.name}>
          <input value={form.name} onChange={set('name')} autoComplete="off" className={errors.name ? 'invalid' : ''} aria-label="Full name" />
        </Field>
        <Field label="Username" error={errors.username} hint="Used to sign in. Cannot be changed later.">
          <input value={form.username} onChange={set('username')} autoComplete="off" className={errors.username ? 'invalid' : ''} aria-label="Username" />
        </Field>
        <Field label="Email (optional)" error={errors.email}>
          <input type="email" value={form.email} onChange={set('email')} autoComplete="off" className={errors.email ? 'invalid' : ''} aria-label="Email" />
        </Field>
        <Field label="Phone (optional)">
          <input type="tel" value={form.phone} onChange={set('phone')} autoComplete="off" aria-label="Phone" />
        </Field>
        <div className="span-2">
          <Field label="Role"><RolePicker value={form.role} onChange={set('role')} /></Field>
        </div>
        <div className="span-2">
          <PasswordWithGenerator id="new-user-password" value={form.password} onChange={set('password')} error={errors.password} />
          <div className="alert alert-info" style={{ marginBottom: 0 }}>
            Share this password with the user securely. They can change it from <strong>Profile &amp; password</strong> after signing in.
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ── Edit user ───────────────────────────────────────────────────────────────
function EditUserModal({ target, isSelf, onClose, onSaved }) {
  const { toast } = useUI();
  const [form, setForm] = useState({
    name: target.name || '', email: target.email || '', phone: target.phone || '',
    role: target.role, active: !!target.active,
  });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (v) => setForm(f => ({ ...f, [k]: v?.target ? v.target.value : v }));

  async function submit() {
    const errs = {};
    if (!form.name.trim()) errs.name = 'Full name is required.';
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errs.email = 'Enter a valid email address.';
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setSaving(true);
    setServerError('');
    try {
      const body = { name: form.name.trim(), email: form.email.trim(), phone: form.phone.trim() };
      if (!isSelf) { body.role = form.role; body.active = form.active; }
      const u = await api(`/users/${target.id}`, { method: 'PUT', body });
      toast(`${u.name || u.username} updated.`, 'success');
      onSaved(u);
    } catch (e) {
      setServerError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={`Edit ${target.name || target.username}`} size="lg" onClose={onClose} as="form" onSubmit={submit}
      footer={<>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>
      </>}>
      {serverError && <div className="alert alert-error" role="alert">{serverError}</div>}
      <div className="form-grid">
        <Field label="Full name" error={errors.name}>
          <input value={form.name} onChange={set('name')} className={errors.name ? 'invalid' : ''} aria-label="Full name" />
        </Field>
        <Field label="Username" hint="Usernames cannot be changed.">
          <input value={target.username} disabled aria-label="Username" />
        </Field>
        <Field label="Email" error={errors.email}>
          <input type="email" value={form.email} onChange={set('email')} className={errors.email ? 'invalid' : ''} aria-label="Email" />
        </Field>
        <Field label="Phone">
          <input type="tel" value={form.phone} onChange={set('phone')} aria-label="Phone" />
        </Field>
        <div className="span-2">
          <Field label="Role" hint={isSelf ? 'You cannot change your own role.' : 'Changing the role signs the user out of all sessions.'}>
            <RolePicker value={form.role} onChange={set('role')} disabled={isSelf} />
          </Field>
          <label className="checkbox-row" style={{ opacity: isSelf ? 0.55 : 1 }}>
            <input type="checkbox" checked={form.active} disabled={isSelf}
              onChange={e => setForm(f => ({ ...f, active: e.target.checked }))} />
            Account is active {isSelf && <span className="muted small">(you cannot deactivate yourself)</span>}
          </label>
        </div>
      </div>
    </Modal>
  );
}

// ── Reset password ──────────────────────────────────────────────────────────
function ResetPasswordModal({ target, onClose }) {
  const { toast } = useUI();
  const [password, setPassword] = useState(generatePassword());
  const [error, setError] = useState('');
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    const p = passwordProblem(password);
    setError(p || '');
    if (p) return;
    setSaving(true);
    setServerError('');
    try {
      const res = await api(`/users/${target.id}/reset-password`, { method: 'POST', body: { password } });
      toast(res.message || 'Password reset.', 'success');
      onClose();
    } catch (e) {
      setServerError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={`Reset password for @${target.username}`} onClose={onClose} as="form" onSubmit={submit}
      footer={<>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Resetting…' : 'Reset password'}</button>
      </>}>
      {serverError && <div className="alert alert-error" role="alert">{serverError}</div>}
      <div className="alert alert-warning">
        {target.name || target.username} will be <strong>signed out on every device</strong> and must use the new password next time.
      </div>
      <PasswordWithGenerator id="reset-password" value={password} onChange={setPassword} error={error} />
    </Modal>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────
export default function UsersPage() {
  const { user: me, setUser } = useAuth();
  const { toast, confirm } = useUI();
  const { data, loading, error, reload, setData } = useApi('/users');
  const users = useMemo(() => data || [], [data]);

  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [modal, setModal] = useState(null); // { type: 'add'|'edit'|'reset', user }
  const [busyId, setBusyId] = useState(null);

  const stats = useMemo(() => {
    const active = users.filter(u => u.active);
    return {
      admin: active.filter(u => u.role === 'admin').length,
      sales: active.filter(u => u.role === 'sales').length,
      inventory: active.filter(u => u.role === 'inventory').length,
      inactive: users.length - active.length,
    };
  }, [users]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return users.filter(u =>
      (!s || [u.name, u.username, u.email, u.phone].some(v => (v || '').toLowerCase().includes(s))) &&
      (!role || u.role === role) &&
      (!status || (status === 'active' ? u.active : !u.active)));
  }, [users, q, role, status]);

  const replaceUser = (u) => setData(prev => (prev || []).map(x => (x.id === u.id ? u : x)));

  async function toggleActive(u) {
    const activating = !u.active;
    const ok = await confirm({
      title: activating ? `Activate ${u.name || u.username}?` : `Deactivate ${u.name || u.username}?`,
      message: activating
        ? 'They will be able to sign in again with their existing password.'
        : 'They will be signed out immediately and will not be able to sign in. Their history (invoices, stock movements, audit entries) is kept.',
      confirmText: activating ? 'Activate' : 'Deactivate',
      danger: !activating,
    });
    if (!ok) return;
    setBusyId(u.id);
    try {
      const updated = await api(`/users/${u.id}`, { method: 'PUT', body: { active: activating } });
      replaceUser(updated);
      toast(`${updated.name || updated.username} ${activating ? 'activated' : 'deactivated'}.`, 'success');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Users & Roles"
        subtitle="Create staff accounts, assign roles and control who can sign in."
        actions={<button className="btn btn-primary" onClick={() => setModal({ type: 'add' })}>＋ Add user</button>}
      />

      <div className="grid-4 mb-2">
        <StatCard label="Administrators" value={stats.admin} hint="Active" accent="purple" />
        <StatCard label="Sales staff" value={stats.sales} hint="Active" accent="blue" />
        <StatCard label="Inventory staff" value={stats.inventory} hint="Active" accent="amber" />
        <StatCard label="Inactive" value={stats.inactive} hint="Cannot sign in" accent="red" />
      </div>

      <Card flush>
        <div className="toolbar" style={{ padding: '14px 14px 0' }}>
          <SearchInput value={q} onChange={setQ} placeholder="Search name, username, email, phone…" className="grow" />
          <select value={role} onChange={e => setRole(e.target.value)} aria-label="Filter by role">
            <option value="">All roles</option>
            {ROLES.map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
          <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Filter by status">
            <option value="">Any status</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>

        <AsyncBlock loading={loading && !data} error={error} onRetry={reload}>
          {filtered.length === 0 ? (
            users.length === 0
              ? <EmptyState icon="👥" title="No users yet" message="Add your first team member to get started." />
              : <EmptyState icon="🔍" title="No matching users" message="Try a different search or filter." />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Contact</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Last sign-in</th>
                    <th className="num">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(u => {
                    const isSelf = u.id === me.id;
                    return (
                      <tr key={u.id} className={u.active ? '' : 'dimmed'}>
                        <td>
                          <div className="row" style={{ gap: 10 }}>
                            <span className="avatar" aria-hidden="true">{initials(u.name || u.username)}</span>
                            <div style={{ minWidth: 0 }}>
                              <div className="cell-title">
                                {u.name || u.username} {isSelf && <span className="muted small">(you)</span>}
                              </div>
                              <div className="cell-sub">@{u.username}</div>
                            </div>
                          </div>
                        </td>
                        <td>
                          {u.email || u.phone ? (
                            <>
                              {u.email && <div className="small truncate" style={{ maxWidth: 220 }}>{u.email}</div>}
                              {u.phone && <div className="cell-sub">{u.phone}</div>}
                            </>
                          ) : <span className="muted">—</span>}
                        </td>
                        <td><RoleBadge role={u.role} /></td>
                        <td>{u.active ? <Badge color="green">Active</Badge> : <Badge color="gray">Inactive</Badge>}</td>
                        <td className="small nowrap" title={u.last_login_at ? fmtDateTime(u.last_login_at) : 'Never signed in'}>
                          {u.last_login_at ? fmtRelative(u.last_login_at) : <span className="muted">Never</span>}
                        </td>
                        <td className="actions">
                          <button className="btn btn-sm" onClick={() => setModal({ type: 'edit', user: u })}>Edit</button>
                          <button className="btn btn-sm" onClick={() => setModal({ type: 'reset', user: u })}>Reset password</button>
                          <button
                            className={`btn btn-sm ${u.active ? 'btn-danger' : 'btn-success'}`}
                            disabled={isSelf || busyId === u.id}
                            title={isSelf ? 'You cannot deactivate yourself' : undefined}
                            onClick={() => toggleActive(u)}>
                            {u.active ? 'Deactivate' : 'Activate'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </AsyncBlock>
      </Card>

      {modal?.type === 'add' && (
        <AddUserModal
          onClose={() => setModal(null)}
          onSaved={(u) => { setData(prev => [...(prev || []), u]); setModal(null); reload(); }}
        />
      )}
      {modal?.type === 'edit' && (
        <EditUserModal
          target={modal.user}
          isSelf={modal.user.id === me.id}
          onClose={() => setModal(null)}
          onSaved={(u) => {
            replaceUser(u);
            if (u.id === me.id) setUser(prev => ({ ...prev, name: u.name, email: u.email, phone: u.phone }));
            setModal(null);
          }}
        />
      )}
      {modal?.type === 'reset' && <ResetPasswordModal target={modal.user} onClose={() => setModal(null)} />}
    </>
  );
}
