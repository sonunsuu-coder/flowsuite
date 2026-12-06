import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, ArrowRight, Building2, Mail, ShieldCheck } from 'lucide-react';
import { AuthShell } from '../components/auth-shell';
import { Button, Field, Input, Spinner } from '../components/ui';
import { api, ApiError, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { roleLabel } from '../lib/format';
import type { InviteInfo, Session } from '../lib/types';

const schema = z
  .object({
    name: z.string().min(2, 'Enter your full name.'),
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

export function AcceptInvitePage() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const { session, setSession, logout } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  const inviteQuery = useQuery({
    queryKey: ['invite', token],
    queryFn: () => api.get<InviteInfo>(`/invites/${token}`),
    enabled: Boolean(token),
    retry: false,
    // The invite becomes invalid as soon as it is accepted. Do not refetch on
    // focus/reconnect, which would surface a 409 on the success screen.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const acceptNew = handleSubmit(async (values) => {
    setServerError(null);
    try {
      const next = await api.post<Session>(`/invites/${token}/accept`, {
        name: values.name,
        password: values.password,
      });
      setSession(next);
      navigate('/dashboard', { replace: true });
    } catch (error) {
      setServerError(errorMessage(error));
    }
  });

  const acceptExisting = async () => {
    setServerError(null);
    setJoining(true);
    try {
      const next = await api.post<Session>(`/invites/${token}/accept`, {});
      setSession(next);
      navigate('/dashboard', { replace: true });
    } catch (error) {
      setServerError(errorMessage(error));
    } finally {
      setJoining(false);
    }
  };

  if (inviteQuery.isLoading) {
    return (
      <AuthShell title="Loading invitation" subtitle="Checking that this invite is still valid.">
        <div className="flex justify-center py-10">
          <Spinner className="h-6 w-6" />
        </div>
      </AuthShell>
    );
  }

  if (inviteQuery.isError) {
    const error = inviteQuery.error;
    return (
      <AuthShell title="Invitation unavailable" subtitle="This invite may have expired or been used.">
        <div className="space-y-5">
          <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3.5">
            <AlertCircle className="mt-0.5 h-5 w-5 text-rose-600" />
            <p className="text-sm text-rose-800">
              {error instanceof ApiError
                ? error.message
                : 'We could not load this invitation. Ask an admin to send a new one.'}
            </p>
          </div>
          <Link to="/login">
            <Button variant="secondary" className="w-full">
              Back to sign in
            </Button>
          </Link>
        </div>
      </AuthShell>
    );
  }

  const invite = inviteQuery.data!;
  const signedInAsInvitee = session?.user.email.toLowerCase() === invite.email.toLowerCase();

  return (
    <AuthShell
      title={`Join ${invite.organizationName}`}
      subtitle={`${invite.invitedBy} invited you to collaborate as a ${roleLabel(invite.role).toLowerCase()}.`}
    >
      <div className="mb-5 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
            <Building2 className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">
              {invite.organizationName}
            </p>
            <p className="flex items-center gap-1 text-xs text-slate-500">
              <Mail className="h-3 w-3" />
              {invite.email}
            </p>
          </div>
          <span className="ml-auto rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
            {roleLabel(invite.role)}
          </span>
        </div>
      </div>

      {serverError ? (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm font-medium text-rose-700">
          {serverError}
        </div>
      ) : null}

      {invite.hasAccount ? (
        signedInAsInvitee ? (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-sm text-emerald-800">
              <ShieldCheck className="mt-0.5 h-5 w-5 text-emerald-600" />
              You are signed in as {session?.user.email}. Accept to join this workspace.
            </div>
            <Button className="w-full" size="lg" loading={joining} onClick={acceptExisting}>
              Join workspace
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              An account already exists for <span className="font-semibold">{invite.email}</span>.
              Sign in with that account to accept the invitation.
            </p>
            {session ? (
              <Button
                variant="secondary"
                className="w-full"
                onClick={async () => {
                  await logout();
                  navigate(`/login?redirect=${encodeURIComponent(`/invite/${token}`)}`);
                }}
              >
                Sign out of {session.user.email}
              </Button>
            ) : null}
            <Link to={`/login?redirect=${encodeURIComponent(`/invite/${token}`)}`}>
              <Button className="w-full" size="lg">
                Sign in to accept
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </div>
        )
      ) : (
        <form onSubmit={acceptNew} className="space-y-4">
          <p className="text-sm text-slate-600">
            Create your account to join <span className="font-semibold">{invite.organizationName}</span>.
          </p>
          <Field label="Your name" htmlFor="name" error={errors.name?.message}>
            <Input id="name" placeholder="Ada Lovelace" autoComplete="name" {...register('name')} />
          </Field>
          <Field
            label="Password"
            htmlFor="password"
            error={errors.password?.message}
            hint="At least 8 characters, including a letter and a number."
          >
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              placeholder="Create a password"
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
              placeholder="Repeat your password"
              {...register('confirmPassword')}
            />
          </Field>
          <Button type="submit" className="w-full" size="lg" loading={isSubmitting}>
            Accept invitation
            <ArrowRight className="h-4 w-4" />
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
