import { Building2, ChartColumn, Contact, CreditCard, FileText, FolderOpen, Home, Inbox, LogOut, Mail, Menu, Moon, Receipt, ScrollText, ShieldCheck, Sun, Truck, UserRound, Users, Wallet, Workflow, type LucideIcon } from 'lucide-react';
import { Fragment, Suspense, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';

import { Skeleton } from '../components/ui';
import { Bell } from '../features/notifications/Bell';
import { useAuth } from './auth';

export type NavItem = { to: string; label: string; icon: LucideIcon; permission?: string; operator?: boolean; group?: string };

export const NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: Home },
  { to: '/invoices', label: 'Invoices', group: 'Documents', icon: Receipt, permission: 'documents.view' },
  { to: '/quotations', label: 'Quotations', icon: FileText, permission: 'documents.view' },
  { to: '/documents', label: 'All documents', icon: FolderOpen, permission: 'documents.view' },
  { to: '/storage', label: 'Document storage', icon: Inbox, permission: 'incoming.view' },
  { to: '/customers', label: 'Customers', group: 'Relationships', icon: Contact, permission: 'parties.view' },
  { to: '/vendors', label: 'Vendors', icon: Truck, permission: 'parties.view' },
  { to: '/payments', label: 'Payments', group: 'Money', icon: Wallet, permission: 'payments.view' },
  { to: '/reports', label: 'Reports', icon: ChartColumn, permission: 'payments.view' },
  { to: '/email', label: 'Email', group: 'Delivery', icon: Mail, permission: 'email.send' },
  { to: '/workflows', label: 'Automations', icon: Workflow, permission: 'workflows.view' },
  { to: '/settings/company', label: 'Company settings', group: 'Workspace', icon: Building2 },
  { to: '/settings/users', label: 'Users and roles', icon: Users, permission: 'users.view' },
  { to: '/settings/activity', label: 'Activity log', icon: ScrollText, permission: 'audit.view' },
  { to: '/settings/billing', label: 'Subscription', icon: CreditCard, permission: 'company.manage' },
  { to: '/platform', label: 'Operator console', icon: ShieldCheck, operator: true },
  { to: '/account', label: 'My account', icon: UserRound },
];

function readTheme() {
  try {
    return localStorage.getItem('flowdocs-theme');
  } catch {
    return null;
  }
}

function useThemeToggle() {
  const [theme, setTheme] = useState(() => {
    const saved = readTheme() ?? (matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    document.documentElement.dataset.theme = saved;
    return saved;
  });
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem('flowdocs-theme', next);
    } catch {
      // Storage can be blocked; the choice then lasts until reload.
    }
    setTheme(next);
  };
  return { theme, toggle };
}

export function AppShell() {
  const { user, can, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const { theme, toggle } = useThemeToggle();
  const location = useLocation();
  // Each item carries its group's name, so a heading still appears when the first item is hidden.
  let group: string | undefined;
  const items = NAV.map((item) => ({ ...item, group: (group = item.group ?? group) })).filter(
    (item) => (!item.permission || can(item.permission)) && (!item.operator || user?.is_operator),
  );

  return (
    <div className="min-h-screen md:flex">
      {open && <div className="fixed inset-0 z-20 bg-black/40 md:hidden" onClick={() => setOpen(false)} />}
      <nav
        aria-label="Main"
        className={`fixed inset-y-0 left-0 z-30 flex w-60 flex-col bg-sidebar text-on-sidebar transition-transform md:sticky md:top-0 md:h-screen md:w-16 md:translate-x-0 lg:w-60 ${open ? '' : 'max-md:-translate-x-full max-md:invisible'}`}
      >
        <p className="px-5 py-5 text-xl font-bold tracking-tight md:px-0 md:text-center lg:px-5 lg:text-left">
          <span className="hidden md:inline lg:hidden">F</span>
          <span className="md:hidden lg:inline">FlowDocs</span>
        </p>
        <ul className="flex-1 overflow-y-auto pb-4">
          {items.map(({ to, label, icon: Icon, group }, i) => (
            <Fragment key={to}>
              {group && group !== items[i - 1]?.group && (
                <li role="presentation" className="mt-4 mb-1 px-5 text-xs font-semibold opacity-70 md:mx-3 md:border-t md:border-white/15 md:px-0 lg:mx-0 lg:border-0 lg:px-5">
                  <span className="md:hidden lg:inline">{group}</span>
                </li>
              )}
              <li>
                <NavLink
                  to={to}
                  end={to === '/'}
                  title={label}
                  onClick={() => setOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 border-l-[3px] px-4 py-2 text-sm md:justify-center lg:justify-start ${isActive ? 'border-accent bg-white/10 font-semibold' : 'border-transparent font-medium text-on-sidebar/85 hover:bg-white/5 hover:text-on-sidebar'}`
                  }
                >
                  <Icon size={17} strokeWidth={1.75} aria-hidden />
                  <span className="md:sr-only lg:not-sr-only">{label}</span>
                </NavLink>
              </li>
            </Fragment>
          ))}
        </ul>
      </nav>

      <div className="min-w-0 flex-1">
        <header className="flex items-center gap-3 border-b border-line bg-surface px-4 py-2 sm:px-6">
          <button type="button" aria-label="Open menu" className="rounded p-1.5 hover:bg-hover md:hidden" onClick={() => setOpen(true)}>
            <Menu size={20} />
          </button>
          <p className="min-w-0 flex-1 truncate text-sm font-semibold">{user?.company_name}</p>
          <Bell />
          <button type="button" onClick={toggle} aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'} className="rounded p-2 hover:bg-hover">
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <div className="text-right text-xs max-sm:hidden">
            <p className="font-medium">{user?.name}</p>
            <p className="text-muted">{user?.roles.map((r) => r.name).join(', ')}</p>
          </div>
          <button type="button" onClick={() => void signOut()} aria-label="Sign out" className="rounded p-2 hover:bg-hover">
            <LogOut size={18} />
          </button>
        </header>
        {(user?.access === 'lapsed' || user?.access === 'suspended') && (
          <p role="status" className="border-b border-line bg-surface px-4 py-2 text-sm text-danger">
            {user.access === 'lapsed' ? 'This account is read-only because its subscription has ended.' : 'This account is read-only because it has been suspended.'}{' '}
            {can('company.manage') && <Link to="/settings/billing" className="underline">Subscription</Link>}
          </p>
        )}
        <main className="mx-auto max-w-7xl p-4 sm:p-6" key={location.pathname}>
          <Suspense fallback={<Skeleton />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
