import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, LockKeyhole } from 'lucide-react';

import { ActionButton } from '../../../components/ui/ActionButton';
import { Icon } from '../../../components/ui/Icon';
import { useAuth } from '../../auth/hooks/useAuth';
import { OperatorApiError } from '../api/orderApi';
import { changeOperatorPassword, getOperatorProfile, operatorProfileKey, updateOperatorProfile, type OperatorProfile } from '../api/profileApi';
import { OperatorLoadingState } from '../components/OperatorLoadingState';
import { OperatorPanel } from '../components/OperatorPanel';
import { PageHeader } from '../components/PageHeader';
import './operator-profile.css';

function initials(name: string) {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('') || 'OP';
}

function ProfileForm({ profile, onConfirmed }: { profile: OperatorProfile; onConfirmed: (next: OperatorProfile) => void }) {
  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const lock = useRef(false);
  const dirty = name.trim() !== profile.name || phone.trim() !== profile.phone;

  useEffect(() => { setName(profile.name); setPhone(profile.phone); }, [profile.name, profile.phone]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || !dirty) return;
    setMessage(''); setError('');
    const next = { name: name.trim(), phone: phone.trim() };
    if (!next.name) { setError('Enter your full name.'); return; }
    if (next.phone !== profile.phone && next.phone && (!/^\+?[\d\s().-]+$/.test(next.phone) || !/^\d{9,12}$/.test(next.phone.replace(/\D/g, '')))) {
      setError('Enter a valid phone number (9–12 digits).'); return;
    }
    lock.current = true; setSaving(true);
    try {
      const confirmed = await updateOperatorProfile(profile, next);
      onConfirmed(confirmed);
      setName(confirmed.name); setPhone(confirmed.phone);
      if (confirmed.name !== next.name || confirmed.phone.replace(/\D/g, '') !== next.phone.replace(/\D/g, '')) {
        setError('The server did not confirm all requested changes. Only confirmed profile data is displayed.');
      } else {
        setMessage('Profile changes saved.');
      }
    } catch (cause) {
      setError(cause instanceof OperatorApiError && [403, 405].includes(cause.status)
        ? 'This account is not permitted to update its profile.'
        : 'Unable to confirm the profile changes. Refresh your profile before trying again.');
      // PATCH may have partially succeeded. Refresh authoritative data, not a local fake success.
      try { onConfirmed(await getOperatorProfile(profile.id)); } catch { /* Keep the failure visible. */ }
    } finally { lock.current = false; setSaving(false); }
  }

  return <OperatorPanel title="Personal information">
    <form onSubmit={save} aria-busy={saving}>
      <div className="fields two">
        <label><span>Full name</span><input autoComplete="name" required value={name} disabled={saving} onChange={e => { setName(e.target.value); setMessage(''); setError(''); }} /></label>
        <label><span>Email address</span><input type="email" value={profile.email} readOnly /></label>
        <label><span>Phone number</span><input type="tel" autoComplete="tel" placeholder="Not provided" value={phone} disabled={saving} onChange={e => { setPhone(e.target.value); setMessage(''); setError(''); }} /></label>
        <label><span>Role</span><input value={profile.role} readOnly /></label>
      </div>
      <div className="form-actions op-profile-actions">
        {error && <p className="op-profile-error" role="alert">{error}</p>}
        {message && <p className="op-profile-success" role="status">{message}</p>}
        <ActionButton variant="secondary" disabled={saving || !dirty} onClick={() => { setName(profile.name); setPhone(profile.phone); setError(''); setMessage(''); }}>Cancel</ActionButton>
        <ActionButton type="submit" disabled={saving || !dirty}>{saving ? 'Saving…' : 'Save changes'}</ActionButton>
      </div>
    </form>
  </OperatorPanel>;
}

function PasswordField({ label, placeholder, value, onChange, autoComplete, disabled }: {
  label: string; placeholder: string; value: string; onChange: (value: string) => void; autoComplete: string; disabled: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return <label>
    <span>{label}</span>
    <div className="op-profile-password-input">
      <input type={visible ? 'text' : 'password'} placeholder={placeholder} value={value} onChange={e => onChange(e.target.value)} autoComplete={autoComplete} required disabled={disabled} />
      <button type="button" aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`} aria-pressed={visible} disabled={disabled} onClick={() => setVisible(v => !v)}>{visible ? <EyeOff size={16} /> : <Eye size={16} />}</button>
    </div>
  </label>;
}

function ChangePasswordDialog({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);
  const close = () => { if (!lock.current) onClose(); };
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    setError('');
    if (!oldPassword || !newPassword || !confirmation) { setError('Complete all password fields.'); return; }
    if (oldPassword === newPassword) { setError('The new password must be different from your current password.'); return; }
    if (newPassword !== confirmation) { setError('New passwords do not match.'); return; }
    lock.current = true; setPending(true);
    try {
      await changeOperatorPassword(oldPassword, newPassword, confirmation);
      setOldPassword(''); setNewPassword(''); setConfirmation('');
      onSuccess();
    } catch (cause) {
      // Never show raw BE validation payloads, which can contain passwords.
      const status = cause instanceof OperatorApiError ? cause.status : undefined;
      setError(status === 422 ? 'Check the password requirements and try again.'
        : status === 400 || status === 401 || status === 403 ? 'Password change rejected. Check your current password and password requirements, or sign in again.'
        : status === 404 || status === 405 ? 'Password change is currently unavailable.'
        : 'Unable to confirm the password change. Verify your credentials before trying again.');
    } finally { lock.current = false; setPending(false); }
  }
  return <dialog ref={dialogRef} className="op-profile-dialog" aria-labelledby="op-change-password-title" onCancel={event => { event.preventDefault(); close(); }}>
    <form onSubmit={submit} aria-busy={pending}>
      <header className="op-profile-dialog-header"><h2 id="op-change-password-title">Change password</h2><button type="button" className="op-profile-close" aria-label="Close change password" disabled={pending} onClick={close}><Icon name="close" size={18} /></button></header>
      <div className="op-profile-dialog-body fields">
        <PasswordField label="Current password" placeholder="Enter current password" value={oldPassword} onChange={setOldPassword} autoComplete="current-password" disabled={pending} />
        <PasswordField label="New password" placeholder="Enter new password" value={newPassword} onChange={setNewPassword} autoComplete="new-password" disabled={pending} />
        <PasswordField label="Confirm new password" placeholder="Re-enter new password" value={confirmation} onChange={setConfirmation} autoComplete="new-password" disabled={pending} />
        {error && <p role="alert" className="op-profile-error">{error}</p>}
      </div>
      <footer className="op-profile-dialog-footer"><ActionButton variant="secondary" onClick={close} disabled={pending}>Cancel</ActionButton><ActionButton type="submit" disabled={pending || !oldPassword || !newPassword || !confirmation}>{pending ? 'Updating…' : 'Update password'}</ActionButton></footer>
    </form>
  </dialog>;
}

export function ProfilePage() {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: operatorProfileKey(userId), queryFn: ({ signal }) => getOperatorProfile(userId, signal), enabled: Boolean(userId), retry: false, staleTime: 60_000, refetchOnMount: 'always', refetchOnWindowFocus: false });
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState(false);
  const passwordButton = useRef<HTMLButtonElement>(null);
  // The shared header observes this same user-scoped cache entry.
  const onConfirmed = (next: OperatorProfile) => queryClient.setQueryData(operatorProfileKey(userId), next);
  const profile = query.data;
  const closePassword = () => { setPasswordOpen(false); requestAnimationFrame(() => passwordButton.current?.focus()); };

  return <>
    <PageHeader section="profile" />
    {!userId ? <OperatorPanel><p className="op-profile-error" role="alert">Sign in to view your profile.</p></OperatorPanel>
      : !profile && query.isPending ? <OperatorPanel><OperatorLoadingState label="Loading profile…" /></OperatorPanel>
      : <div className="profile-layout op-account-profile">
        <aside className="profile-card">
          <div className="profile-avatar">{initials(profile?.name || user?.name || '')}</div>
          <h2>{profile?.name || user?.name || '—'}</h2>
          <p>{profile?.email || user?.email || '—'}</p>
          <div className="profile-meta"><span><small>Role</small><strong>{profile?.role || user?.role || '—'}</strong></span></div>
        </aside>
        <div className="profile-main">
          {query.isError && <OperatorPanel><div className="op-profile-load-error"><p className="op-profile-error" role="alert">Unable to refresh your profile. Please try again.</p><ActionButton variant="secondary" icon="refresh" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry</ActionButton></div></OperatorPanel>}
          {profile && !query.isError && <ProfileForm key={profile.id} profile={profile} onConfirmed={onConfirmed} />}
          <OperatorPanel title="Account security">
            <div className="op-profile-security-row"><LockKeyhole size={20} aria-hidden="true" /><div><strong>Password</strong><p>Update your account password.</p></div><button ref={passwordButton} className="button button-secondary" type="button" onClick={() => { setPasswordSuccess(false); setPasswordOpen(true); }}>Change password</button></div>
            {passwordSuccess && <p className="op-profile-success op-profile-password-success" role="status">Password updated successfully.</p>}
          </OperatorPanel>
        </div>
      </div>}
    {passwordOpen && userId && <ChangePasswordDialog key={userId} onClose={closePassword} onSuccess={() => { setPasswordSuccess(true); closePassword(); }} />}
  </>;
}
