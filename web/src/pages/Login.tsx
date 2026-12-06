import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowRight, Lock, Mail } from 'lucide-react';
import { AuthShell } from '../components/auth-shell';
import { Button, Field, Input } from '../components/ui';
import { useAuth } from '../lib/auth';
import { errorMessage } from '../lib/api';

const schema = z.object({
  email: z.string().email('Enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

type FormValues = z.infer<typeof schema>;

export function LoginPage() {
  const { login, session } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [serverError, setServerError] = useState<string | null>(null);
  const redirect = searchParams.get('redirect') ?? '/dashboard';

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  useEffect(() => {
    if (session) navigate(redirect, { replace: true });
  }, [session, navigate, redirect]);

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      await login(values.email, values.password);
      navigate(redirect, { replace: true });
    } catch (error) {
      setServerError(errorMessage(error));
    }
  });

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to your organization workspace.">
      <form onSubmit={onSubmit} className="space-y-4">
        {serverError ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm font-medium text-rose-700">
            {serverError}
          </div>
        ) : null}

        <Field label="Work email" htmlFor="email" error={errors.email?.message}>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="you@company.com"
              className="pl-10"
              {...register('email')}
            />
          </div>
        </Field>

        <Field label="Password" htmlFor="password" error={errors.password?.message}>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              placeholder="••••••••"
              className="pl-10"
              {...register('password')}
            />
          </div>
        </Field>

        <div className="flex justify-end">
          <Link
            to="/forgot-password"
            className="text-xs font-semibold text-brand-600 hover:text-brand-700"
          >
            Forgot password?
          </Link>
        </div>

        <Button type="submit" className="w-full" size="lg" loading={isSubmitting}>
          Sign in
          <ArrowRight className="h-4 w-4" />
        </Button>

        <p className="text-center text-sm text-slate-500">
          New to FlowSuite?{' '}
          <Link to="/register" className="font-semibold text-brand-600 hover:text-brand-700">
            Create a workspace
          </Link>
        </p>
      </form>

      <div className="mt-8 rounded-xl border border-slate-200 bg-white px-4 py-3.5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Demo workspace
        </p>
        <div className="mt-1 space-y-1 text-xs text-slate-600">
          <p>
            Owner: <span className="font-semibold">owner@flowsuite.dev</span>
          </p>
          <p>
            Also <span className="font-semibold">admin@</span>, <span className="font-semibold">manager@</span>, and{' '}
            <span className="font-semibold">member@flowsuite.dev</span>
          </p>
          <p>
            Password: <span className="font-semibold">Password123!</span>
          </p>
        </div>
        <p className="mt-1 text-[11px] text-slate-400">
          Available after running the seed with <code>SEED_DEMO=true</code>.
        </p>
      </div>
    </AuthShell>
  );
}
