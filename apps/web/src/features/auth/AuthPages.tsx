import { ApiError, unwrap } from '@flowdocs/api-client';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';

import { authApi, useAuth } from '../../app/auth';
import { Button, ErrorNote, Input } from '../../components/ui';

function Frame({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <aside className="flex flex-col justify-center bg-sidebar px-8 py-6 text-on-sidebar lg:px-16">
        <p className="text-2xl font-semibold">FlowDocs</p>
        <p className="mt-1 opacity-80">Automate. Organize. Grow.</p>
      </aside>
      <main className="flex items-start justify-center p-6 lg:items-center">
        <div className="w-full max-w-sm space-y-5">
          <div>
            <h1 className="text-2xl font-semibold">{title}</h1>
            <p className="text-sm text-muted">{subtitle}</p>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

const values = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
};

/** The token travels after # so it never reaches server logs. */
const useLinkToken = () => useLocation().hash.slice(1);

export function LoginPage() {
  const { signIn } = useAuth();
  const login = useMutation({
    mutationFn: (v: Record<string, string>) =>
      unwrap(
        authApi.POST('/api/v1/auth/login', {
          body: { email: v.email!, password: v.password!, code: v.code ?? '', client: 'web', device_name: navigator.platform },
        }),
      ),
    onSuccess: signIn,
  });
  // Once asked for, the field stays, so a wrong code can be typed again.
  const [needsCode, setNeedsCode] = useState(false);
  if (!needsCode && login.error instanceof ApiError && login.error.code === 'mfa_required') setNeedsCode(true);
  return (
    <Frame title="Sign in" subtitle="Welcome back.">
      <form className="space-y-4" onSubmit={(e) => login.mutate(values(e))}>
        <Input label="Email" name="email" type="email" autoComplete="email" required />
        <Input label="Password" name="password" type="password" autoComplete="current-password" required />
        {needsCode && <Input label="Sign-in code" name="code" inputMode="numeric" autoComplete="one-time-code" hint="From your authenticator app, or a recovery code." required autoFocus />}
        <ErrorNote error={login.error} />
        <Button type="submit" busy={login.isPending} className="w-full">Sign in</Button>
      </form>
      <p className="flex justify-between text-sm">
        <Link to="/forgot-password" className="text-primary underline">Forgot password?</Link>
        <Link to="/register" className="text-primary underline">Create a company</Link>
      </p>
    </Frame>
  );
}

export function RegisterPage() {
  const { signIn } = useAuth();
  const register = useMutation({
    mutationFn: (v: Record<string, string>) =>
      unwrap(
        authApi.POST('/api/v1/auth/register', {
          body: { company_name: v.company!, name: v.name!, email: v.email!, password: v.password!, client: 'web' },
        }),
      ),
    // The signed-out guard then sends a new company to its settings.
    onSuccess: signIn,
  });
  return (
    <Frame title="Create your company" subtitle="You will be its Company Admin.">
      <form className="space-y-4" onSubmit={(e) => register.mutate(values(e))}>
        <Input label="Company name" name="company" required maxLength={120} />
        <Input label="Your name" name="name" autoComplete="name" required maxLength={120} />
        <Input label="Work email" name="email" type="email" autoComplete="email" required />
        <Input label="Password" name="password" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters." />
        <ErrorNote error={register.error} />
        <Button type="submit" busy={register.isPending} className="w-full">Create company</Button>
      </form>
      <Link to="/login" className="text-sm text-primary underline">I already have an account</Link>
    </Frame>
  );
}

export function ForgotPasswordPage() {
  const forgot = useMutation({
    mutationFn: (v: Record<string, string>) =>
      unwrap(authApi.POST('/api/v1/auth/password/forgot', { body: { email: v.email! } })),
  });
  return (
    <Frame title="Reset your password" subtitle="We will email you a link.">
      {forgot.data ? (
        <p role="status">{forgot.data.detail}</p>
      ) : (
        <form className="space-y-4" onSubmit={(e) => forgot.mutate(values(e))}>
          <Input label="Email" name="email" type="email" required />
          <ErrorNote error={forgot.error} />
          <Button type="submit" busy={forgot.isPending} className="w-full">Send link</Button>
        </form>
      )}
      <Link to="/login" className="text-sm text-primary underline">Back to sign in</Link>
    </Frame>
  );
}

export function ResetPasswordPage() {
  const token = useLinkToken();
  const reset = useMutation({
    mutationFn: (v: Record<string, string>) =>
      unwrap(authApi.POST('/api/v1/auth/password/reset', { body: { token, password: v.password! } })),
  });
  return (
    <Frame title="Choose a new password" subtitle="All your devices will be signed out.">
      {reset.data ? (
        <p role="status">{reset.data.detail}</p>
      ) : (
        <form className="space-y-4" onSubmit={(e) => reset.mutate(values(e))}>
          <Input label="New password" name="password" type="password" autoComplete="new-password" minLength={10} required />
          <ErrorNote error={reset.error} />
          <Button type="submit" busy={reset.isPending} className="w-full">Change password</Button>
        </form>
      )}
      <Link to="/login" className="text-sm text-primary underline">Go to sign in</Link>
    </Frame>
  );
}

export function AcceptInvitationPage() {
  const token = useLinkToken();
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const accept = useMutation({
    mutationFn: (v: Record<string, string>) =>
      unwrap(
        authApi.POST('/api/v1/auth/invitations/accept', {
          body: { token, name: v.name!, password: v.password!, client: 'web' },
        }),
      ),
    onSuccess: (tokens) => {
      signIn(tokens);
      void navigate('/');
    },
  });
  return (
    <Frame title="Join your team" subtitle="Set your name and password.">
      <form className="space-y-4" onSubmit={(e) => accept.mutate(values(e))}>
        <Input label="Your name" name="name" required maxLength={120} />
        <Input label="Password" name="password" type="password" autoComplete="new-password" minLength={10} required />
        <ErrorNote error={accept.error} />
        <Button type="submit" busy={accept.isPending} className="w-full">Accept invitation</Button>
      </form>
    </Frame>
  );
}
