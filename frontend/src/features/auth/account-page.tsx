import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '../../hooks';
import { apiErrorMessage } from '../../lib/api-error';
import { updateProfile } from './auth-slice';

export function AccountPage() {
  const dispatch = useAppDispatch();
  const user = useAppSelector((state) => state.auth.user);
  const status = useAppSelector((state) => state.auth.status);
  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    if (newPassword && newPassword !== confirmPassword) {
      setError('The new passwords do not match.');
      return;
    }

    const emailChanged = email.trim().toLowerCase() !== user?.email;
    const passwordChanged = Boolean(newPassword);
    if (!passwordChanged && !emailChanged && name.trim() === user?.name) {
      setError('Make at least one change before saving.');
      return;
    }

    try {
      await dispatch(updateProfile({
        currentPassword,
        ...(name.trim() !== user?.name ? { name: name.trim() } : {}),
        ...(emailChanged ? { email: email.trim() } : {}),
        ...(newPassword ? { newPassword } : {}),
      })).unwrap();
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setMessage(emailChanged || passwordChanged
        ? 'Your account was updated. Other sessions were signed out.'
        : 'Your account was updated.');
    } catch (requestError) {
      setError(typeof requestError === 'string'
        ? requestError
        : apiErrorMessage(requestError, 'Could not update your account.'));
    }
  }

  return (
    <main className="settings-shell">
      <header className="desk-header">
        <Link className="brand-lockup" to="/"><span className="brand-mark">l</span><span>live-helpdesk</span></Link>
        <nav className="workspace-links" aria-label="Workspace navigation">
          <Link to="/">Tickets</Link>
          {user?.role === 'ADMIN' && <Link to="/admin/users">User management</Link>}
        </nav>
      </header>
      <section className="settings-content">
        <div className="desk-title-row">
          <div>
            <p className="eyebrow">WORKSPACE / ACCOUNT</p>
            <h1>Account settings</h1>
            <p>Update your profile and sign-in details.</p>
          </div>
          <span className="role-pill">{user?.role.replaceAll('_', ' ')}</span>
        </div>
        <form className="settings-card" onSubmit={(event) => void submit(event)}>
          <div>
            <h2>Profile</h2>
            <p>Your role is managed by an administrator and cannot be changed here.</p>
          </div>
          <label>Full name
            <input autoComplete="name" minLength={2} maxLength={100} required value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label>Email address
            <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <div className="settings-section-heading">
            <h2>Change password</h2>
            <p>Leave the new password fields blank to keep your current password.</p>
          </div>
          <label>New password
            <input type="password" autoComplete="new-password" minLength={8} maxLength={72} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
          </label>
          <label>Confirm new password
            <input type="password" autoComplete="new-password" minLength={8} maxLength={72} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
          </label>
          <label>Current password <span className="field-note">Required to save any account changes.</span>
            <input type="password" autoComplete="current-password" minLength={8} required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
          </label>
          {error && <p className="inline-error" role="alert">{error}</p>}
          {message && <p className="inline-success" role="status">{message}</p>}
          <div className="settings-actions">
            <Link className="text-button" to="/">Cancel</Link>
            <button className="primary-button" type="submit" disabled={status === 'loading'}>
              {status === 'loading' ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
