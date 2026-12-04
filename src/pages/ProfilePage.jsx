import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { api } from '../lib/api.js';
import { PageHeader, Card, Field, PasswordInput, RoleBadge } from '../components/ui/index.jsx';
import { ROLE_DESCRIPTIONS } from '../lib/nav.js';
import { initials } from '../lib/format.js';

export default function ProfilePage() {
  const { user, setUser } = useAuth();
  const { toast } = useUI();

  // ── Profile ──
  const [profile, setProfile] = useState({ name: user.name || '', email: user.email || '', phone: user.phone || '' });
  const [pErr, setPErr] = useState('');
  const [pSaving, setPSaving] = useState(false);
  const pDirty = profile.name !== (user.name || '') || profile.email !== (user.email || '') || profile.phone !== (user.phone || '');

  async function saveProfile(e) {
    e.preventDefault();
    setPErr('');
    if (!profile.name.trim()) { setPErr('Name is required.'); return; }
    setPSaving(true);
    try {
      const u = await api('/auth/profile', { method: 'PUT', body: profile });
      setUser(u);
      toast('Profile updated.', 'success');
    } catch (err) {
      setPErr(err.message);
    } finally {
      setPSaving(false);
    }
  }

  // ── Password ──
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [pwMsg, setPwMsg] = useState(null);
  const [pwSaving, setPwSaving] = useState(false);

  async function changePassword(e) {
    e.preventDefault();
    setPwMsg(null);
    if (!pw.current || !pw.next || !pw.confirm) return setPwMsg({ type: 'error', text: 'All fields are required.' });
    if (pw.next.length < 8 || !/[A-Za-z]/.test(pw.next) || !/\d/.test(pw.next)) {
      return setPwMsg({ type: 'error', text: 'New password must be at least 8 characters with a letter and a number.' });
    }
    if (pw.next !== pw.confirm) return setPwMsg({ type: 'error', text: 'New passwords do not match.' });
    setPwSaving(true);
    try {
      const r = await api('/auth/password', { method: 'PUT', body: { currentPassword: pw.current, newPassword: pw.next } });
      setPw({ current: '', next: '', confirm: '' });
      setPwMsg({ type: 'success', text: r.message });
      toast('Password updated.', 'success');
    } catch (err) {
      setPwMsg({ type: 'error', text: err.message });
    } finally {
      setPwSaving(false);
    }
  }

  return (
    <>
      <PageHeader title="My profile" subtitle="Manage your personal details and password" />
      <div className="grid-main-side">
        <div className="stack">
          <Card title="Personal details">
            <form onSubmit={saveProfile} noValidate>
              {pErr && <div className="alert alert-error">{pErr}</div>}
              <div className="form-grid">
                <Field label="Full name" className="span-2">
                  <input value={profile.name} onChange={e => setProfile(p => ({ ...p, name: e.target.value }))} autoComplete="name" />
                </Field>
                <Field label="Email">
                  <input type="email" value={profile.email} onChange={e => setProfile(p => ({ ...p, email: e.target.value }))} autoComplete="email" />
                </Field>
                <Field label="Phone">
                  <input value={profile.phone} onChange={e => setProfile(p => ({ ...p, phone: e.target.value }))} autoComplete="tel" />
                </Field>
              </div>
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                <button type="submit" className="btn btn-primary" disabled={!pDirty || pSaving}>{pSaving ? 'Saving…' : 'Save changes'}</button>
              </div>
            </form>
          </Card>

          <Card title="Change password" subtitle="Changing your password signs you out on all other devices.">
            <form onSubmit={changePassword} noValidate style={{ maxWidth: 420 }}>
              {pwMsg && <div className={`alert alert-${pwMsg.type}`}>{pwMsg.text}</div>}
              <Field label="Current password">
                <PasswordInput value={pw.current} onChange={v => setPw(p => ({ ...p, current: v }))} autoComplete="current-password" />
              </Field>
              <Field label="New password" hint="At least 8 characters, including a letter and a number.">
                <PasswordInput value={pw.next} onChange={v => setPw(p => ({ ...p, next: v }))} autoComplete="new-password" showStrength />
              </Field>
              <Field label="Confirm new password" error={pw.confirm && pw.confirm !== pw.next ? 'Passwords do not match.' : ''}>
                <PasswordInput value={pw.confirm} onChange={v => setPw(p => ({ ...p, confirm: v }))} autoComplete="new-password" />
              </Field>
              <button type="submit" className="btn btn-primary" disabled={pwSaving}>{pwSaving ? 'Updating…' : 'Update password'}</button>
            </form>
          </Card>
        </div>

        <Card>
          <div style={{ textAlign: 'center', padding: '8px 0 4px' }}>
            <span className="avatar" style={{ width: 64, height: 64, fontSize: 22 }}>{initials(user.name || user.username)}</span>
            <div className="strong" style={{ marginTop: 10, fontSize: 17 }}>{user.name || user.username}</div>
            <div className="muted small">@{user.username}</div>
            <div className="mt-1"><RoleBadge role={user.role} /></div>
          </div>
          <hr className="divider" />
          <p className="small muted" style={{ lineHeight: 1.6 }}>{ROLE_DESCRIPTIONS[user.role]}</p>
          <p className="tiny muted mt-1">Need a different role? Ask an administrator.</p>
        </Card>
      </div>
    </>
  );
}
