import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router';

import { ToastProvider } from '../components/toast';
import { EmptyState, Skeleton } from '../components/ui';
import { AccountPage } from '../features/account/AccountPage';
import {
  AcceptInvitationPage,
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
} from '../features/auth/AuthPages';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { ActivityPage } from '../features/settings/ActivityPage';
import { CompanyPage } from '../features/settings/CompanyPage';
import { UsersPage } from '../features/settings/UsersPage';
import { AppShell } from './AppShell';
import { AuthProvider, useAuth } from './auth';

function SignedIn({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="p-8"><Skeleton /></div>;
  return user ? children : <Navigate to="/login" replace />;
}

function SignedOut({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const { pathname } = useLocation();
  if (loading) return <div className="p-8"><Skeleton /></div>;
  if (!user) return children;
  return <Navigate to={pathname === '/register' ? '/settings/company' : '/'} replace />;
}

function Guard({ permission, children }: { permission: string; children: ReactNode }) {
  const { can } = useAuth();
  return can(permission) ? children : <EmptyState title="You do not have access to this page" />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<SignedOut><LoginPage /></SignedOut>} />
      <Route path="/register" element={<SignedOut><RegisterPage /></SignedOut>} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/accept-invitation" element={<AcceptInvitationPage />} />
      <Route element={<SignedIn><AppShell /></SignedIn>}>
        <Route index element={<DashboardPage />} />
        <Route path="/settings/company" element={<CompanyPage />} />
        <Route path="/settings/users" element={<Guard permission="users.view"><UsersPage /></Guard>} />
        <Route path="/settings/activity" element={<Guard permission="audit.view"><ActivityPage /></Guard>} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="*" element={<EmptyState title="Page not found" action={<Link to="/" className="underline">Go to the dashboard</Link>} />} />
      </Route>
    </Routes>
  );
}

export function App() {
  const [queries] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 15_000 } } }));
  return (
    <QueryClientProvider client={queries}>
      <AuthProvider>
        <ToastProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
