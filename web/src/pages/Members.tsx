import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Check,
  Copy,
  Link2,
  Mail,
  MailPlus,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../lib/auth';
import { api, errorMessage } from '../lib/api';
import type {
  Member,
  OrganizationOverview,
  PendingInvite,
  Role,
} from '../lib/types';
import { formatDate, formatDateTime, roleLabel } from '../lib/format';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Spinner,
} from '../components/ui';
import { RoleBadge } from '../components/status-badges';

const inviteSchema = z.object({
  email: z.string().email('Enter a valid email address.'),
  role: z.enum(['ADMIN', 'MANAGER', 'MEMBER']),
});

type InviteValues = z.infer<typeof inviteSchema>;

interface MembersResponse {
  members: Member[];
  pendingInvites: PendingInvite[];
}

interface CreatedInvite {
  email: string;
  role: Role;
  inviteUrl: string;
}

export function MembersPage() {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [createdInvite, setCreatedInvite] = useState<CreatedInvite | null>(null);
  const [copied, setCopied] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<Member | null>(null);

  const membersQuery = useQuery({
    queryKey: ['members'],
    queryFn: () => api.get<MembersResponse>('/organization/members'),
  });

  const organizationQuery = useQuery({
    queryKey: ['organization'],
    queryFn: () => api.get<OrganizationOverview>('/organization'),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<InviteValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { role: 'MEMBER' },
  });

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['members'] });
    void queryClient.invalidateQueries({ queryKey: ['organization'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['audit'] });
  };

  const inviteMutation = useMutation({
    mutationFn: (values: InviteValues) =>
      api.post<{ invite: PendingInvite; inviteUrl: string }>('/organization/invites', values),
    onSuccess: (data) => {
      setCreatedInvite({
        email: data.invite.email,
        role: data.invite.role,
        inviteUrl: data.inviteUrl,
      });
      reset({ email: '', role: 'MEMBER' });
      refreshAll();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const roleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: Role }) =>
      api.patch(`/organization/members/${userId}`, { role }),
    onSuccess: () => {
      toast.success('Member role updated');
      refreshAll();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const removeMutation = useMutation({
    mutationFn: (userId: string) => api.delete(`/organization/members/${userId}`),
    onSuccess: () => {
      toast.success('Member removed');
      setRemoveTarget(null);
      refreshAll();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const revokeMutation = useMutation({
    mutationFn: (inviteId: string) => api.delete(`/organization/invites/${inviteId}`),
    onSuccess: () => {
      toast.success('Invitation revoked');
      refreshAll();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const usage = organizationQuery.data?.usage;
  const atSeatLimit =
    usage?.seats.limit !== null &&
    usage?.seats.limit !== undefined &&
    usage.seats.used >= usage.seats.limit;
  const isOwner = session?.role === 'OWNER';

  const copyInvite = async () => {
    if (!createdInvite) return;
    try {
      await navigator.clipboard.writeText(createdInvite.inviteUrl);
      setCopied(true);
      toast.success('Invite link copied');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy the link. Select it manually.');
    }
  };

  return (
    <div>
      <PageHeader
        title="Members"
        description="Manage who can access your organization and what they can do."
        actions={
          <Button
            onClick={() => {
              setCreatedInvite(null);
              setInviteOpen(true);
            }}
            disabled={atSeatLimit}
          >
            <UserPlus className="h-4 w-4" />
            Invite member
          </Button>
        }
      />

      {atSeatLimit ? (
        <div className="mb-5 flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 text-amber-600" />
            <p className="text-sm text-amber-800">
              Your <span className="font-semibold">{usage?.seats.limit}-seat</span> plan limit has
              been reached. Remove a member or upgrade to invite more people.
            </p>
          </div>
          {isOwner ? (
            <Link to="/billing">
              <Button size="sm" variant="secondary">
                View plans
              </Button>
            </Link>
          ) : null}
        </div>
      ) : null}

      {membersQuery.isLoading ? (
        <div className="flex h-64 items-center justify-center">
          <Spinner />
        </div>
      ) : membersQuery.data ? (
        <div className="space-y-6">
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Team members</h2>
                <p className="text-xs text-slate-500">
                  {membersQuery.data.members.length} of{' '}
                  {usage?.seats.limit ?? 'unlimited'} seats used
                </p>
              </div>
              <Badge tone="brand">{membersQuery.data.members.length}</Badge>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left">
                <thead className="table-head">
                  <tr>
                    <th className="px-5 py-3">Member</th>
                    <th className="px-5 py-3">Role</th>
                    <th className="px-5 py-3">Joined</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {membersQuery.data.members.map((member) => {
                    const isSelf = member.userId === session?.user.id;
                    const canEditRole = isOwner && !isSelf && member.role !== 'OWNER';
                    const canRemove = isOwner && !isSelf && member.role !== 'OWNER';
                    return (
                      <tr key={member.id} className="transition hover:bg-slate-50/60">
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-3">
                            <Avatar name={member.name} size="md" />
                            <div>
                              <p className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
                                {member.name}
                                {isSelf ? <Badge tone="sky">You</Badge> : null}
                              </p>
                              <p className="text-[11px] text-slate-500">{member.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-4">
                          {canEditRole ? (
                            <Select
                              value={member.role}
                              onChange={(event) =>
                                roleMutation.mutate({
                                  userId: member.userId,
                                  role: event.target.value as Role,
                                })
                              }
                              disabled={roleMutation.isPending}
                              className="h-8 w-32 py-0 text-xs"
                            >
                              <option value="ADMIN">Admin</option>
                              <option value="MANAGER">Manager</option>
                              <option value="MEMBER">Member</option>
                            </Select>
                          ) : (
                            <RoleBadge role={member.role} />
                          )}
                        </td>
                        <td className="px-5 py-4 text-[11px] text-slate-500">
                          {formatDate(member.joinedAt)}
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex justify-end">
                            {canRemove ? (
                              <button
                                onClick={() => setRemoveTarget(member)}
                                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                                title="Remove member"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-300">—</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Pending invitations</h2>
                <p className="text-xs text-slate-500">Invites expire after seven days.</p>
              </div>
              <Badge tone="slate">{membersQuery.data.pendingInvites.length}</Badge>
            </div>
            {membersQuery.data.pendingInvites.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-left">
                  <thead className="table-head">
                    <tr>
                      <th className="px-5 py-3">Email</th>
                      <th className="px-5 py-3">Role</th>
                      <th className="px-5 py-3">Expires</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {membersQuery.data.pendingInvites.map((invite) => (
                      <tr key={invite.id} className="transition hover:bg-slate-50/60">
                        <td className="px-5 py-3.5">
                          <span className="inline-flex items-center gap-2 text-[13px] text-slate-700">
                            <Mail className="h-3.5 w-3.5 text-slate-400" />
                            {invite.email}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <RoleBadge role={invite.role} />
                        </td>
                        <td className="px-5 py-3.5 text-[11px] text-slate-500">
                          {formatDateTime(invite.expiresAt)}
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex justify-end">
                            <Button
                              variant="ghost"
                              size="sm"
                              loading={revokeMutation.isPending}
                              onClick={() => revokeMutation.mutate(invite.id)}
                            >
                              Revoke
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="px-5 py-10 text-center">
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                  <MailPlus className="h-5 w-5" />
                </div>
                <p className="mt-3 text-sm font-medium text-slate-700">No pending invitations</p>
                <p className="mt-1 text-xs text-slate-500">
                  Invite a teammate to join your organization.
                </p>
              </div>
            )}
          </div>
        </div>
      ) : (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title="Could not load members"
          description="Please refresh the page and try again."
        />
      )}

      <Modal
        open={inviteOpen}
        onClose={() => {
          setInviteOpen(false);
          setCreatedInvite(null);
          setCopied(false);
          reset({ email: '', role: 'MEMBER' });
        }}
        title={createdInvite ? 'Invitation ready' : 'Invite a member'}
        description={
          createdInvite
            ? 'Share this single-use link with your teammate. Email delivery is out of scope for this project.'
            : 'They will join your organization with the role you choose.'
        }
        footer={
          createdInvite ? (
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  setInviteOpen(false);
                  setCreatedInvite(null);
                  setCopied(false);
                }}
              >
                Done
              </Button>
              <Button onClick={copyInvite}>
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Copied' : 'Copy invite link'}
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setInviteOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                form="invite-form"
                loading={isSubmitting || inviteMutation.isPending}
              >
                Send invitation
              </Button>
            </>
          )
        }
      >
        {createdInvite ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3.5">
              <Check className="h-5 w-5 text-emerald-600" />
              <div>
                <p className="text-sm font-semibold text-emerald-800">
                  Invite created for {createdInvite.email}
                </p>
                <p className="text-xs text-emerald-700">
                  Role: {roleLabel(createdInvite.role)} · expires in 7 days
                </p>
              </div>
            </div>
            <div>
              <p className="label">Invite link</p>
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2">
                <Link2 className="ml-1 h-4 w-4 shrink-0 text-slate-400" />
                <input
                  readOnly
                  value={createdInvite.inviteUrl}
                  className="min-w-0 flex-1 bg-transparent text-xs text-slate-600 focus:outline-none"
                  onFocus={(event) => event.target.select()}
                />
                <Button size="sm" variant="secondary" onClick={copyInvite}>
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </Button>
              </div>
            </div>
            <p className="text-xs text-slate-500">
              The invite link can only be viewed now. You can revoke the invitation from the
              pending list at any time.
            </p>
          </div>
        ) : (
          <form
            id="invite-form"
            className="space-y-4"
            onSubmit={handleSubmit((values) => inviteMutation.mutate(values))}
          >
            <Field label="Email address" htmlFor="invite-email" error={errors.email?.message} required>
              <Input
                id="invite-email"
                type="email"
                placeholder="teammate@company.com"
                {...register('email')}
              />
            </Field>
            <Field label="Role" htmlFor="invite-role" error={errors.role?.message}>
              <Select id="invite-role" {...register('role')}>
                <option value="MEMBER">Member — view assigned work</option>
                <option value="MANAGER">Manager — manage projects and tasks</option>
                <option value="ADMIN">Admin — manage people and workspace</option>
              </Select>
            </Field>
            <p className="text-xs text-slate-500">
              Owners are the only role that can manage billing. You can change roles after the
              invitation is accepted.
            </p>
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        size="sm"
        title="Remove this member?"
        description="They will lose access to your organization immediately. Their assigned tasks will become unassigned."
        footer={
          <>
            <Button variant="secondary" onClick={() => setRemoveTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={removeMutation.isPending}
              onClick={() => removeTarget && removeMutation.mutate(removeTarget.userId)}
            >
              Remove member
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          <span className="font-semibold text-slate-900">{removeTarget?.name}</span> ({removeTarget?.email})
          will be removed from the organization.
        </p>
      </Modal>
    </div>
  );
}
