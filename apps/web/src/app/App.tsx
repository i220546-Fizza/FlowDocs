import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DOC_TYPES, type DocType } from '@flowdocs/api-client';
import { lazy, useState, type ReactNode } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router';

import { ToastProvider } from '../components/toast';
import { EmptyState, Skeleton } from '../components/ui';
import {
  AcceptInvitationPage,
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
} from '../features/auth/AuthPages';
import { DocumentPage } from '../features/documents/DocumentPage';
import { DocumentsPage } from '../features/documents/DocumentsPage';
import { EditDocumentPage, NewDocumentPage } from '../features/documents/EditorPage';
import { EmailPage } from '../features/email/EmailPage';
import { NotificationsPage } from '../features/notifications/NotificationsPage';
import { PartiesPage } from '../features/parties/PartiesPage';
import { ActivityPage } from '../features/settings/ActivityPage';
import { CompanyPage } from '../features/settings/CompanyPage';
import { UsersPage } from '../features/settings/UsersPage';
import { WorkflowsPage } from '../features/workflows/WorkflowsPage';
import { ReviewPage } from '../features/intake/ReviewPage';
import { StoragePage } from '../features/intake/StoragePage';
import { PaymentsPage } from '../features/payments/PaymentsPage';
import { AppShell } from './AppShell';
import { AuthProvider, useAuth } from './auth';

// Loaded when first opened, to keep the first screen quick.
const DashboardPage = lazy(() => import('../features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const ReportsPage = lazy(() => import('../features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const BuilderPage = lazy(() => import('../features/workflows/BuilderPage').then((m) => ({ default: m.BuilderPage })));
const PlatformPage = lazy(() => import('../features/platform/PlatformPage').then((m) => ({ default: m.PlatformPage })));
const BillingPage = lazy(() => import('../features/billing/BillingPage').then((m) => ({ default: m.BillingPage })));
const AccountPage = lazy(() => import('../features/account/AccountPage').then((m) => ({ default: m.AccountPage })));
const CustomerPage = lazy(() => import('../features/parties/CustomerPage').then((m) => ({ default: m.CustomerPage })));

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
        {(Object.keys(DOC_TYPES) as DocType[]).map((type) => (
          <Route key={type} path={DOC_TYPES[type].path}>
            <Route index element={<Guard permission="documents.view"><DocumentsPage key={type} type={type} /></Guard>} />
            {!DOC_TYPES[type].needsInvoice && (
              <Route path="new" element={<Guard permission="documents.manage"><NewDocumentPage type={type} /></Guard>} />
            )}
          </Route>
        ))}
        <Route path="/email" element={<Guard permission="email.send"><EmailPage /></Guard>} />
        <Route path="/workflows" element={<Guard permission="workflows.view"><WorkflowsPage /></Guard>} />
        <Route path="/workflows/new" element={<Guard permission="workflows.manage"><BuilderPage /></Guard>} />
        <Route path="/workflows/:id" element={<Guard permission="workflows.manage"><BuilderPage /></Guard>} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/documents" element={<Guard permission="documents.view"><DocumentsPage key="all" /></Guard>} />
        <Route path="/documents/:id" element={<Guard permission="documents.view"><DocumentPage /></Guard>} />
        <Route path="/documents/:id/edit" element={<Guard permission="documents.manage"><EditDocumentPage /></Guard>} />
        <Route path="/customers" element={<Guard permission="parties.view"><PartiesPage key="customers" kind="customers" /></Guard>} />
        <Route path="/customers/:id" element={<Guard permission="parties.view"><CustomerPage /></Guard>} />
        <Route path="/payments" element={<Guard permission="payments.view"><PaymentsPage /></Guard>} />
        <Route path="/reports" element={<Guard permission="payments.view"><ReportsPage /></Guard>} />
        <Route path="/storage" element={<Guard permission="incoming.view"><StoragePage /></Guard>} />
        <Route path="/storage/:id" element={<Guard permission="incoming.view"><ReviewPage /></Guard>} />
        <Route path="/vendors" element={<Guard permission="parties.view"><PartiesPage key="vendors" kind="vendors" /></Guard>} />
        <Route path="/settings/company" element={<CompanyPage />} />
        <Route path="/settings/users" element={<Guard permission="users.view"><UsersPage /></Guard>} />
        <Route path="/settings/activity" element={<Guard permission="audit.view"><ActivityPage /></Guard>} />
        <Route path="/settings/billing" element={<Guard permission="company.manage"><BillingPage /></Guard>} />
        <Route path="/platform" element={<PlatformPage />} />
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
