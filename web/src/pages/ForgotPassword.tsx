import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, ArrowRight, MailCheck } from 'lucide-react';
import { AuthShell } from '../components/auth-shell';
import { Button, Field, Input } from '../components/ui';
import { api, errorMessage } from '../lib/api';

const schema = z.object({
  email: z.string().email('Enter a valid email address.'),
});

type FormValues = z.infer<typeof schema>;

interface ForgotResponse {
  message: string;
  resetUrl?: string;
}

export function ForgotPasswordPage() {
  const [serverError, setServerError] = useState<string | null>(null);
  const [response, setResponse] = useState<ForgotResponse | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      const result = await api.post<ForgotResponse>('/auth/forgot-password', values);
      setResponse(result);
    } catch (error) {
      setServerError(errorMessage(error));
    }
  });

  return (
    <AuthShell
      title={response ? 'Check your inbox' : 'Reset your password'}
      subtitle={
        response
          ? 'If the account exists, a reset link has been generated.'
          : 'Enter the email you use for FlowSuite and we will create a reset link.'
      }
    >
      {response ? (
        <div className="space-y-5">
          <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3.5">
            <MailCheck className="mt-0.5 h-5 w-5 text-emerald-600" />
            <p className="text-sm text-emerald-800">{response.message}</p>
          </div>

          {response.resetUrl ? (
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Development mode
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Email delivery is out of scope for this project. Use this one-time link:
              </p>
              <Link
                to={response.resetUrl.replace(/^https?:\/\/[^/]+/, '')}
                className="mt-2 block break-all text-xs font-semibold text-brand-600 hover:text-brand-700"
              >
                {response.resetUrl}
              </Link>
            </div>
          ) : null}

          <Link to="/login">
            <Button variant="secondary" className="w-full" size="lg">
              <ArrowLeft className="h-4 w-4" />
              Back to sign in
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

          <Field label="Work email" htmlFor="email" error={errors.email?.message}>
            <Input
              id="email"
              type="email"
              placeholder="you@company.com"
              autoComplete="email"
              {...register('email')}
            />
          </Field>

          <Button type="submit" className="w-full" size="lg" loading={isSubmitting}>
            Send reset link
            <ArrowRight className="h-4 w-4" />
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
