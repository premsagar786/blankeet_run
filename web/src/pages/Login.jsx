import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { ROLE_PATHS, roleLabel } from '../lib/format';
import { Wordmark } from '../components/Brand';
import { Banner, Button, Field, Input } from '../components/ui';

const ACCESS_RULES = [
  'Volunteers claim stock and deliver; they cannot write inventory.',
  'Shelter managers only see and edit their own shelter.',
  'Collection managers own their point\u2019s stock and pickups.',
  'Admins review exceptions and audit history, but cannot claim stock.',
];

export default function Login() {
  const { user, signIn } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const signedIn = await signIn(email.trim(), password);
      navigate(ROLE_PATHS[signedIn.role] || '/');
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-grid">
      <aside className="login-rail">
        <figure className="login-photo">
          <img
            src="/images/donation-drive.jpg"
            alt="Volunteers sharing folded clothes and blankets with women at a community donation drive in India"
          />
          <figcaption>Warmth, shared. Every blanket finds a home.</figcaption>
        </figure>

        <div className="login-rail-copy">
          <Link to="/" aria-label="Blanket Run home">
            <Wordmark />
          </Link>

          <h1 className="login-title">One shared view of every blanket.</h1>
          <p className="login-lede">
            Sign in to coordinate pickup, stock, shelter requests, and deliveries for your role. Access is
            scoped server-side to the work you are responsible for.
          </p>

          <ul className="login-rules">
            {ACCESS_RULES.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </div>
      </aside>

      <main className="login-main">
        <div className="login-wrap">
          <div className="login-card panel">
            <div className="login-card-head">
              <span className="eyebrow">Secure sign in</span>
              <h2 className="login-card-title">Welcome back</h2>
              <p className="section-copy">Use the email address and password issued for your role.</p>
            </div>

            {user ? (
              <Banner tone="info" className="mb-5" title={`You are signed in as ${user.fullName}`}>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <Button size="sm" onClick={() => navigate(ROLE_PATHS[user.role] || '/')}>
                    Continue to dashboard
                  </Button>
                  <span className="small muted">{user.roleLabel || roleLabel(user.role)}</span>
                </div>
              </Banner>
            ) : null}

            {error ? (
              <Banner tone="error" className="mb-5" title="Could not sign you in">
                <p>{error.message}</p>
              </Banner>
            ) : null}

            <form className="login-form" onSubmit={submit} noValidate>
              <Field label="Email address">
                <Input
                  type="email"
                  name="email"
                  autoComplete="username"
                  inputMode="email"
                  required
                  maxLength={160}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@organisation.in"
                  aria-invalid={error?.code === 'INVALID_CREDENTIALS' || error?.code === 'VALIDATION_ERROR' || undefined}
                />
              </Field>

              <Field label="Password">
                <div className="password-field">
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    autoComplete="current-password"
                    required
                    maxLength={200}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Your password"
                    aria-invalid={error?.code === 'INVALID_CREDENTIALS' || undefined}
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </Field>

              <Button type="submit" size="lg" disabled={submitting} className="login-submit">
                {submitting ? 'Signing in\u2026' : 'Sign in'}
              </Button>
            </form>

            <div className="login-card-foot">
              <Link to="/" className="link small">
                Back to home
              </Link>
              <span className="small muted">Need access? Contact your city coordinator.</span>
            </div>
          </div>

          <p className="login-help small muted">
            Donating blankets or winter clothing does not require an account.{' '}
            <Link to="/donate" className="link">
              Offer a donation
            </Link>
            .
          </p>
        </div>
      </main>
    </div>
  );
}
