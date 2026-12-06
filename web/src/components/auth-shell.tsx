import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Layers, ShieldCheck, Sparkles, Users } from 'lucide-react';

const highlights = [
  { icon: ShieldCheck, text: 'Strict multi-tenant data isolation on every request' },
  { icon: Users, text: 'Owner, Admin, Manager, and Member permissions' },
  { icon: Sparkles, text: 'Plan limits and entitlements enforced server-side' },
];

export function AuthShell({
  children,
  title,
  subtitle,
}: {
  children: ReactNode;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="min-h-screen bg-slate-50 lg:grid lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden bg-ink-950 p-10 lg:flex lg:flex-col lg:justify-between xl:p-14">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-600/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 -left-20 h-96 w-96 rounded-full bg-indigo-500/10 blur-3xl" />

        <Link to="/" className="relative flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-600 text-base font-black text-white shadow-lg shadow-brand-900/50">
            F
          </div>
          <div>
            <p className="text-lg font-bold tracking-tight text-white">FlowSuite</p>
            <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-slate-400">
              Workspace platform
            </p>
          </div>
        </Link>

        <div className="relative max-w-lg">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-semibold text-slate-300">
            <Layers className="h-3.5 w-3.5 text-brand-300" />
            Multi-tenant SaaS core
          </div>
          <h1 className="text-4xl font-bold leading-[1.15] tracking-tight text-white xl:text-[42px]">
            One workspace for teams, projects, customers, and billing.
          </h1>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-slate-400">
            FlowSuite gives every organization an isolated workspace with real roles, real plan
            limits, and a complete audit trail.
          </p>

          <ul className="mt-8 space-y-3.5">
            {highlights.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-3 text-sm text-slate-300">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white/10">
                  <Icon className="h-3.5 w-3.5 text-brand-300" />
                </span>
                {text}
              </li>
            ))}
          </ul>

          <div className="mt-10 rounded-2xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Professional plan usage</span>
              <span>42%</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
              <div className="h-full w-[42%] rounded-full bg-gradient-to-r from-brand-400 to-brand-300" />
            </div>
            <div className="mt-4 grid grid-cols-3 gap-3 text-center">
              {[
                ['Seats', '18 / 50'],
                ['Projects', '9 / ∞'],
                ['API calls', '42k / 100k'],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-white/[0.04] px-2 py-2.5">
                  <p className="text-[10px] text-slate-500">{label}</p>
                  <p className="mt-0.5 text-xs font-semibold text-white">{value}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        <p className="relative flex items-center gap-2 text-xs text-slate-500">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          Built for the FlowSuite engineering internship programme
        </p>
      </div>

      <div className="flex min-h-screen items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <Link to="/" className="mb-8 flex items-center gap-2.5 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-sm font-black text-white">
              F
            </div>
            <span className="text-lg font-bold tracking-tight text-slate-900">FlowSuite</span>
          </Link>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h2>
          <p className="mt-1.5 text-sm text-slate-500">{subtitle}</p>
          <div className="mt-7">{children}</div>
        </div>
      </div>
    </div>
  );
}
