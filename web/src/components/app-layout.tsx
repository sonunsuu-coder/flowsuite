import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Building2,
  CreditCard,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  Sparkles,
  Users,
  UsersRound,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { roleLabel } from '../lib/format';
import { Avatar, Badge, Button, ProgressBar, cn } from './ui';

const allNav = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['OWNER', 'ADMIN', 'MANAGER', 'MEMBER'] },
  { to: '/projects', label: 'Projects', icon: FolderKanban, roles: ['OWNER', 'ADMIN', 'MANAGER', 'MEMBER'] },
  { to: '/customers', label: 'Customers', icon: UsersRound, roles: ['OWNER', 'ADMIN', 'MANAGER'] },
  { to: '/members', label: 'Members', icon: Users, roles: ['OWNER', 'ADMIN'] },
  { to: '/billing', label: 'Billing & plan', icon: CreditCard, roles: ['OWNER'] },
  { to: '/audit', label: 'Audit log', icon: ScrollText, roles: ['OWNER', 'ADMIN'] },
] as const;

export function AppLayout() {
  const { session, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  if (!session) return null;

  const nav = allNav.filter((item) => (item.roles as readonly string[]).includes(session.role));
  const workspaceNav = nav.slice(0, 3);
  const adminNav = nav.slice(3);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center gap-2.5 px-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-600 text-sm font-black text-white shadow-lg shadow-brand-900/40">
          F
        </div>
        <span className="text-[17px] font-bold tracking-tight text-white">FlowSuite</span>
        <button
          className="ml-auto rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="mx-3 mb-5 flex items-center gap-2.5 rounded-xl border border-white/5 bg-white/[0.04] px-3 py-2.5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-xs font-bold text-white">
          {session.organization.name.slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold text-white">{session.organization.name}</p>
          <p className="text-[11px] text-slate-400">{roleLabel(session.role)}</p>
        </div>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-4">
        <div>
          <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
            Workspace
          </p>
          <div className="space-y-1">
            {workspaceNav.map((item) => (
              <NavItem key={item.to} item={item} onClick={() => setMobileOpen(false)} />
            ))}
          </div>
        </div>
        {adminNav.length ? (
          <div>
            <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
              Organization
            </p>
            <div className="space-y-1">
              {adminNav.map((item) => (
                <NavItem key={item.to} item={item} onClick={() => setMobileOpen(false)} />
              ))}
            </div>
          </div>
        ) : null}
      </nav>

      <div className="mx-3 mb-3 rounded-xl border border-white/5 bg-white/[0.04] p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold text-white">
            <Sparkles className="h-3.5 w-3.5 text-brand-300" />
            {session.plan.name} plan
          </div>
          {session.plan.key !== 'professional' && session.role === 'OWNER' ? (
            <NavLink
              to="/billing"
              onClick={() => setMobileOpen(false)}
              className="text-[11px] font-semibold text-brand-300 hover:text-brand-200"
            >
              Upgrade
            </NavLink>
          ) : null}
        </div>
        <div className="mt-2.5 space-y-1.5">
          <div className="flex justify-between text-[11px] text-slate-400">
            <span>Seats</span>
            <span>
              {session.plan.seatLimit === null
                ? 'Unlimited'
                : `Up to ${session.plan.seatLimit}`}
            </span>
          </div>
          <ProgressBar value={0} max={session.plan.seatLimit} className="bg-white/10" />
        </div>
        <p className="mt-2.5 text-[10px] leading-relaxed text-slate-500">
          Billing runs in test mode. No real payments are processed.
        </p>
      </div>

      <div className="border-t border-white/5 p-3">
        <div className="flex items-center gap-2.5 rounded-xl px-2 py-1.5">
          <Avatar name={session.user.name} size="sm" className="ring-ink-950" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-white">{session.user.name}</p>
            <p className="truncate text-[11px] text-slate-400">{session.user.email}</p>
          </div>
          <button
            onClick={handleLogout}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 bg-ink-950 lg:block">{sidebar}</aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink-950/60" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 bg-ink-950 shadow-pop">{sidebar}</aside>
        </div>
      ) : null}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-slate-200/80 bg-white/85 px-4 backdrop-blur sm:px-6 lg:px-8">
          <button
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="hidden items-center gap-2 text-sm text-slate-500 sm:flex">
            <Building2 className="h-4 w-4 text-slate-400" />
            <span className="font-medium text-slate-700">{session.organization.name}</span>
            <span className="text-slate-300">/</span>
            <span className="capitalize">{roleLabel(session.role)} workspace</span>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <Badge tone={session.plan.key === 'professional' ? 'violet' : 'brand'}>
              {session.plan.name}
            </Badge>
            <a
              href="/api/docs"
              target="_blank"
              rel="noreferrer"
              className="hidden text-xs font-semibold text-slate-500 hover:text-slate-900 sm:block"
            >
              API docs
            </a>
            <div className="hidden h-6 w-px bg-slate-200 sm:block" />
            <div className="flex items-center gap-2">
              <Avatar name={session.user.name} size="sm" />
              <div className="hidden leading-tight sm:block">
                <p className="text-xs font-semibold text-slate-800">{session.user.name}</p>
                <p className="text-[10px] text-slate-500">{roleLabel(session.role)}</p>
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function NavItem({
  item,
  onClick,
}: {
  item: (typeof allNav)[number];
  onClick: () => void;
}) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      onClick={onClick}
      className={({ isActive }) =>
        cn(
          'group flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition',
          isActive
            ? 'bg-brand-600 text-white shadow-sm shadow-brand-950/30'
            : 'text-slate-400 hover:bg-white/[0.06] hover:text-white',
        )
      }
    >
      <Icon className="h-4 w-4" />
      {item.label}
    </NavLink>
  );
}
