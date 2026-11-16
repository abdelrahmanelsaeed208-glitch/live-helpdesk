import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '../../hooks';
import { signIn, signUp } from './auth-slice';

type AuthPageProps = { mode: 'login' | 'register' };

export function AuthPage({ mode }: AuthPageProps) {
  const isRegister = mode === 'register';
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { user, status, error } = useAppSelector((state) => state.auth);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  if (user) return <Navigate to="/" replace />;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      if (isRegister) {
        await dispatch(signUp({ name, email, password })).unwrap();
      } else {
        await dispatch(signIn({ email, password })).unwrap();
      }
      navigate('/', { replace: true });
    } catch {
      return;
    }
  }

  return (
    <main className="auth-shell">
      <section className="brand-panel" aria-label="Live Helpdesk">
        <div className="brand-lockup"><span className="brand-mark">L</span><span>live-helpdesk</span></div>
        <div className="brand-copy">
          <p className="eyebrow">SUPPORT THAT MOVES WITH YOU</p>
          <h1>Make every support request feel taken care of.</h1>
          <p className="brand-description">A clear place to ask for help, follow progress, and talk to the people working on it.</p>
        </div>
        <div className="conversation-preview">
          <div className="preview-heading"><span className="live-indicator" /> YOUR SUPPORT, CONNECTED</div>
          <div className="preview-feature"><span aria-hidden="true">01</span><div><strong>One clear place to start</strong><p>Share the details your support team needs.</p></div></div>
          <div className="preview-feature"><span aria-hidden="true">02</span><div><strong>Progress you can follow</strong><p>Know what is happening with every request.</p></div></div>
          <div className="preview-feature"><span aria-hidden="true">03</span><div><strong>A conversation that stays close</strong><p>Reply in real time as your request moves.</p></div></div>
        </div>
        <p className="panel-footer">Thoughtful support, from start to solved.</p>
      </section>

      <section className="form-panel">
        <div className="mobile-brand brand-lockup"><span className="brand-mark">L</span><span>live-helpdesk</span></div>
        <div className="form-wrap">
          <div className="form-intro">
            <p className="eyebrow">YOUR TEAM'S WORKSPACE</p>
            <h2>{isRegister ? 'Create your account' : 'Welcome back'}</h2>
            <p>{isRegister ? 'Set up your helpdesk workspace.' : 'Sign in to pick up where your team left off.'}</p>
          </div>
          <form onSubmit={submit} className="auth-form">
            {isRegister && <label>Name<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Your name" required minLength={2} /></label>}
            <label>Email address<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@company.com" required /></label>
            <label>Password<input type="password" autoComplete={isRegister ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" required minLength={8} /></label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="submit-button" type="submit" disabled={status === 'loading'}>
              {status === 'loading' ? 'Please wait...' : isRegister ? 'Create account' : 'Sign in'}
              <span aria-hidden="true">→</span>
            </button>
          </form>
          <p className="switch-auth">
            {isRegister ? 'Already have an account?' : 'New to Live Helpdesk?'}{' '}
            <Link to={isRegister ? '/login' : '/register'}>{isRegister ? 'Sign in' : 'Create an account'}</Link>
          </p>
        </div>
        <p className="legal-note">By continuing, you agree to your workspace's acceptable use policy.</p>
      </section>
    </main>
  );
}
