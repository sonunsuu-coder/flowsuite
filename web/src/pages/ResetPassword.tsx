import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { AuthShell } from '../components/auth-shell';
import { Button, Field, Input } from '../components/ui';
import { api, errorMessage } from '../lib/api';

const schema = z
  .object({
    password: z
      .string()
      .min(8, 'Use at least 8 characters.')
      .regex(/[A-Za-z]/, 'Include at least one letter.')
      .regex(/[0-9]/, 'Include at least one number.'),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match.',
  });

type FormValues = z.infer<typeof schema>;

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const [serverError, setServerError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      await api.post('/auth/reset-password', { token, password: values.password });
      setDone(true);
    } catch (error) {
      setServerError(errorMessage(error));
    }
  });

  return (
    <AuthShell
      title={done ? 'Password updated' : 'Choose a new password'}
      subtitle={
        done
          ? 'Your password has been changed and all other sessions were signed out.'
          : 'Set a new password for your FlowSuite account.'
      }
    >
      {!token ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-sm text-rose-700">
            This reset link is missing its token. Request a new link from the sign-in page.
          </div>
          <Link to="/forgot-password">
            <Button variant="secondary" className="w-full">
              Request a new link
            </Button>
          </Link>
        </div>
      ) : done ? (
        <div className="space-y-5">
          <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3.5">
            <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-600" />
            <p className="text-sm text-emerald-800">
              Your password has been reset. Sign in with your new password.
            </p>
          </div>
          <Link to="/login">
            <Button className="w-full" size="lg">
              Go to sign in
            </Button>
          </Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          {serverError ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm font-medium text-rose-700">
              {serverError}
            </div>
          ) : null}

          <Field
            label="New password"
            htmlFor="password"
            error={errors.password?.message}
            hint="At least 8 characters, including a letter and a number."
          >
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              placeholder="New password"
              {...register('password')}
            />
          </Field>

          <Field
            label="Confirm password"
            htmlFor="confirmPassword"
            error={errors.confirmPassword?.message}
          >
            <Input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              placeholder="Repeat new password"
              {...register('confirmPassword')}
            />
          </Field>

          <Button type="submit" className="w-full" size="lg" loading={isSubmitting}>
            Update password
          </Button>

          <Link
            to="/login"
            className="flex items-center justify-center gap-1.5 pt-1 text-xs font-semibold text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to sign in
          </Link>
        </form>
      )}
    </AuthShell>
  );
}
