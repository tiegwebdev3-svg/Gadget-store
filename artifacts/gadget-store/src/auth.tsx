import { useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'wouter';

async function call(path: string, body?: object): Promise<{ email?: string | null }> {
  const response = await fetch(`/api/auth/${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Something went wrong. Try again.');
  return data;
}

export function useStaffSession() {
  return useQuery({ queryKey: ['staff-session'], queryFn: () => call('session') });
}

export function SignOutButton() {
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  return <button type="button" className="text-link" data-testid="button-sign-out" onClick={async () => {
    await call('sign-out', {});
    queryClient.clear();
    setLocation('/sign-in');
  }}>Sign out</button>;
}

function AuthLayout({ children }: { children: ReactNode }) {
  return <div className="auth-layout"><div className="auth-brand-panel"><Link href="/" className="brand-lockup"><span className="brand-mark">G</span><span><b>Gadget Store</b><small>GOOD TECH. NO GUESSWORK.</small></span></Link><div><span className="eyebrow">For the people behind the store</span><h1>Run the shop.<br /><em>Keep it honest.</em></h1><p>Sign in with your authorised team account to manage orders and the product catalog.</p></div><Link href="/" className="text-link">Back to the storefront</Link></div><main className="auth-wrap-center">{children}</main></div>;
}

type Mode = 'sign-in' | 'sign-up' | 'forgot';
const titles: Record<Mode, string> = { 'sign-in': 'Welcome back', 'sign-up': 'Create your account', forgot: 'Reset your password' };

function AuthForm({ mode }: { mode: Mode }) {
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // A reset asks for the new password together with the code.
  const askPassword = mode === 'forgot' ? codeSent : !codeSent;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode !== 'sign-in' && !codeSent) {
        await call(mode === 'sign-up' ? 'sign-up' : 'forgot-password', { email, password });
        setPassword('');
        setCodeSent(true);
        return;
      }
      const path = { 'sign-in': 'sign-in', 'sign-up': 'sign-up/verify', forgot: 'reset-password' }[mode];
      await call(path, { email, password, code });
      await queryClient.resetQueries();
      setLocation('/admin');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const action = mode === 'sign-in' ? 'Sign in' : !codeSent ? 'Email me a code' : mode === 'sign-up' ? 'Create account' : 'Set new password';
  return <form className="auth-form" onSubmit={submit}>
    <h2>{titles[mode]}</h2>
    {codeSent && <p>If {email} can have this, a six-digit code is on its way. It expires in 10 minutes.</p>}
    {!codeSent && mode === 'sign-up' && <p>Accounts are for the store owner and invited team members.</p>}
    {!codeSent && <label>Email<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} data-testid="input-auth-email" /></label>}
    {codeSent && <label>Six-digit code<input inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} data-testid="input-auth-code" /></label>}
    {askPassword && <label>{mode === 'forgot' ? 'New password' : 'Password'}<input type="password" autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'} required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} data-testid="input-auth-password" /></label>}
    {error && <p className="auth-error" role="alert">{error}</p>}
    <button className="button button-dark button-wide" disabled={busy} data-testid="button-auth-submit">{busy ? 'Please wait…' : action}</button>
    <div className="auth-links">
      {mode !== 'sign-in' && <Link href="/sign-in" className="text-link">Sign in</Link>}
      {mode !== 'sign-up' && <Link href="/sign-up" className="text-link">Create account</Link>}
      {mode !== 'forgot' && <Link href="/forgot-password" className="text-link">Forgot password?</Link>}
      {codeSent && <button type="button" className="text-link" onClick={() => { setCodeSent(false); setCode(''); setError(''); }}>Start again</button>}
    </div>
  </form>;
}

export const SignInPage = () => <AuthLayout><AuthForm key="sign-in" mode="sign-in" /></AuthLayout>;
export const SignUpPage = () => <AuthLayout><AuthForm key="sign-up" mode="sign-up" /></AuthLayout>;
export const ForgotPasswordPage = () => <AuthLayout><AuthForm key="forgot" mode="forgot" /></AuthLayout>;
