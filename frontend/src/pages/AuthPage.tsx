import { useEffect, useState, type FormEvent } from 'react';
import { confirmResetPassword, confirmSignUp, resetPassword, signIn, signUp } from 'aws-amplify/auth';
import { Gift, LockKeyhole, Mail, Sparkles } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { InputField } from '../components/ui/Input';

type AuthMode = 'signIn' | 'signUp' | 'verify' | 'forgot' | 'reset';

const messageOf = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Please try again.';

export const AuthPage = () => {
  const [mode, setMode] = useState<AuthMode>('signIn');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { refresh, configured, status } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const requestedPath = (location.state as { from?: unknown } | null)?.from;
  const returnTo = typeof requestedPath === 'string' && requestedPath.startsWith('/') && !requestedPath.startsWith('//')
    ? requestedPath
    : '/events';

  useEffect(() => {
    if (status === 'authenticated' && mode === 'signIn') navigate(returnTo, { replace: true });
  }, [status, mode, navigate, returnTo]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (!configured) throw new Error('Authentication is not configured yet. Deploy the auth stack and add its Cognito values to frontend/.env.');
      if (mode === 'signIn') {
        const result = await signIn({ username: email.trim(), password });
        if (result.isSignedIn) {
          await refresh();
          navigate(returnTo, { replace: true });
        } else if (result.nextStep.signInStep === 'CONFIRM_SIGN_UP') {
          setMode('verify');
          setNotice('Verify your email with the code we sent, then sign in.');
        } else if (result.nextStep.signInStep === 'RESET_PASSWORD') {
          setMode('forgot');
          setNotice('Reset your password to continue.');
        } else {
          setNotice(`Additional sign-in step required: ${result.nextStep.signInStep.replaceAll('_', ' ').toLowerCase()}.`);
        }
      } else if (mode === 'signUp') {
        const result = await signUp({
          username: email.trim(),
          password,
          options: { userAttributes: { email: email.trim(), name: name.trim() } },
        });
        if (result.nextStep.signUpStep === 'CONFIRM_SIGN_UP') {
          setMode('verify');
          setNotice('Enter the verification code sent to your email.');
        } else {
          setMode('signIn');
          setNotice('Account created. Sign in to continue.');
        }
      } else if (mode === 'verify') {
        await confirmSignUp({ username: email.trim(), confirmationCode: code.trim() });
        setMode('signIn');
        setCode('');
        setNotice('Email verified. You can sign in now.');
      } else if (mode === 'forgot') {
        const result = await resetPassword({ username: email.trim() });
        if (result.nextStep.resetPasswordStep === 'CONFIRM_RESET_PASSWORD_WITH_CODE') {
          setMode('reset');
          setNotice('Password reset code sent. Check your email.');
        } else {
          setNotice('Follow the instructions sent to your email.');
        }
      } else {
        await confirmResetPassword({
          username: email.trim(),
          confirmationCode: code.trim(),
          newPassword: password,
        });
        setMode('signIn');
        setCode('');
        setPassword('');
        setNotice('Password updated. Sign in with your new password.');
      }
    } catch (submitError) {
      setError(messageOf(submitError));
    } finally {
      setBusy(false);
    }
  };

  const title = mode === 'signUp' ? 'Create your account'
    : mode === 'verify' ? 'Verify your email'
      : mode === 'forgot' ? 'Reset your password'
        : mode === 'reset' ? 'Choose a new password'
          : 'Welcome back';
  const passwordLabel = mode === 'reset' ? 'New password' : 'Password';

  return (
    <div className="sss-animate-in sss-auth-page">
      <section className="sss-auth-intro">
        <span className="sss-auth-eyebrow"><Sparkles size={14} /> PRIVATE TEAM GIFT EXCHANGE</span>
        <h1>Thoughtful gifts.<br />A little holiday magic.</h1>
        <p>Sign in to manage your Secret Santa events, wishlist, and private assignments.</p>
        <div className="sss-auth-decoration" aria-hidden="true"><span>❄</span><Gift size={32} /><span>✦</span></div>
      </section>

      <Card className="sss-auth-card">
        <div className="sss-auth-card-heading">
          <span className="sss-auth-icon"><LockKeyhole size={20} /></span>
          <div>
            <p className="sss-auth-kicker">SECURE ACCOUNT</p>
            <h2>{title}</h2>
          </div>
        </div>

        {!configured && <p className="sss-auth-message" role="status">Add Cognito values from the deployed auth stack to frontend/.env to enable authentication.</p>}
        {error && <p className="sss-auth-error" role="alert">{error}</p>}
        {notice && <p className="sss-auth-message" role="status">{notice}</p>}

        <form className="sss-auth-form" onSubmit={submit}>
          {mode === 'signUp' && <InputField id="auth-name" label="Full name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required />}
          {mode !== 'reset' && <InputField id="auth-email" label="Email address" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />}
          {(mode === 'verify' || mode === 'reset') && <InputField id="auth-code" label="Email verification code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required />}
          {(mode === 'signIn' || mode === 'signUp' || mode === 'reset') && <InputField id="auth-password" label={passwordLabel} type="password" autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} minLength={12} required />}
          <Button className="sss-auth-submit" type="submit" variant="primary" size="lg" disabled={busy || status === 'loading'}>
            <Mail size={17} />
            {busy ? 'Please wait…' : mode === 'signIn' ? 'Sign in' : mode === 'signUp' ? 'Create account' : mode === 'verify' ? 'Verify email' : mode === 'forgot' ? 'Send reset code' : 'Update password'}
          </Button>
        </form>

        <div className="sss-auth-links">
          {mode === 'signIn' && <>
            <button type="button" onClick={() => { setMode('signUp'); setNotice(''); setError(''); }}>Create account</button>
            <span>·</span>
            <button type="button" onClick={() => { setMode('forgot'); setNotice(''); setError(''); }}>Forgot password?</button>
          </>}
          {mode === 'signUp' && <button type="button" onClick={() => { setMode('signIn'); setNotice(''); setError(''); }}>Already have an account? Sign in</button>}
          {(mode === 'verify' || mode === 'reset' || mode === 'forgot') && <button type="button" onClick={() => { setMode('signIn'); setNotice(''); setError(''); }}>Back to sign in</button>}
        </div>
      </Card>
    </div>
  );
};
