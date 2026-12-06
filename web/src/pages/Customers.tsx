import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Archive,
  Building2,
  Mail,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  UsersRound,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '../lib/api';
import type { Customer, Paginated, ProjectSummary } from '../lib/types';
import { formatDate, initials } from '../lib/format';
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
  Textarea,
  cn,
} from '../components/ui';
import { CustomerStatusBadge } from '../components/status-badges';

const schema = z.object({
  name: z.string().min(2, 'Customer name must be at least 2 characters.'),
  company: z.string().max(120).optional(),
  email: z.union([z.string().email('Enter a valid email address.'), z.literal('')]).optional(),
  phone: z.string().max(40).optional(),
  notes: z.string().max(2000).optional(),
});

type FormValues = z.infer<typeof schema>;

export function CustomersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'ACTIVE' | 'ARCHIVED' | 'ALL'>('ACTIVE');
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [projectIds, setProjectIds] = useState<string[]>([]);
  const [confirmCustomer, setConfirmCustomer] = useState<{
    customer: Customer;
    action: 'archive' | 'restore';
  } | null>(null);

  const customersQuery = useQuery({
    queryKey: ['customers', status, search, page],
    queryFn: () =>
      api.get<Paginated<Customer>>(
        `/customers?page=${page}&pageSize=12&status=${status}&search=${encodeURIComponent(search)}`,
      ),
  });

  const projectsQuery = useQuery({
    queryKey: ['projects', 'for-customers'],
    queryFn: () => api.get<Paginated<ProjectSummary>>('/projects?page=1&pageSize=100&status=ACTIVE'),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const openCreate = () => {
    setEditing(null);
    setProjectIds([]);
    reset({ name: '', company: '', email: '', phone: '', notes: '' });
    setFormOpen(true);
  };

  const openEdit = (customer: Customer) => {
    setEditing(customer);
    reset({
      name: customer.name,
      company: customer.company ?? '',
      email: customer.email ?? '',
      phone: customer.phone ?? '',
      notes: customer.notes ?? '',
    });
    setProjectIds(customer.projects.map((project) => project.id));
    setFormOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: (values: FormValues) => {
      const payload = {
        name: values.name,
        company: values.company || null,
        email: values.email || null,
        phone: values.phone || null,
        notes: values.notes || null,
        projectIds,
      };
      return editing
        ? api.patch(`/customers/${editing.id}`, payload)
        : api.post('/customers', payload);
    },
    onSuccess: () => {
      toast.success(editing ? 'Customer updated' : 'Customer added');
      setFormOpen(false);
      setEditing(null);
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const statusMutation = useMutation({
    mutationFn: ({ customer, action }: { customer: Customer; action: 'archive' | 'restore' }) =>
      api.post(`/customers/${customer.id}/${action}`),
    onSuccess: (_data, variables) => {
      toast.success(variables.action === 'archive' ? 'Customer archived' : 'Customer restored');
      setConfirmCustomer(null);
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const projects = projectsQuery.data?.data ?? [];

  return (
    <div>
      <PageHeader
        title="Customers"
        description="Keep account contacts and project relationships in one place."
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Add customer
          </Button>
        }
      />

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            placeholder="Search customers…"
            className="pl-10"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="flex rounded-xl border border-slate-200 bg-white p-1">
          {(['ACTIVE', 'ARCHIVED', 'ALL'] as const).map((value) => (
            <button
              key={value}
              onClick={() => {
                setStatus(value);
                setPage(1);
              }}
              className={cn(
                'rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                status === value
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800',
              )}
            >
              {value === 'ACTIVE' ? 'Active' : value === 'ARCHIVED' ? 'Archived' : 'All'}
            </button>
          ))}
        </div>
      </div>

      {customersQuery.isLoading ? (
        <div className="flex h-64 items-center justify-center">
          <Spinner />
        </div>
      ) : customersQuery.data?.data.length ? (
        <>
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left">
                <thead className="table-head">
                  <tr>
                    <th className="px-5 py-3">Customer</th>
                    <th className="px-5 py-3">Contact</th>
                    <th className="px-5 py-3">Projects</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Added</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {customersQuery.data.data.map((customer) => (
                    <tr key={customer.id} className="group transition hover:bg-slate-50/60">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <Avatar name={customer.name} size="sm" />
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-slate-800">{customer.name}</p>
                            <p className="flex items-center gap-1 text-[11px] text-slate-500">
                              <Building2 className="h-3 w-3" />
                              {customer.company || 'No company'}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-4">
                        <div className="space-y-0.5 text-[11px] text-slate-500">
                          {customer.email ? (
                            <p className="flex items-center gap-1">
                              <Mail className="h-3 w-3" />
                              {customer.email}
                            </p>
                          ) : null}
                          {customer.phone ? <p>{customer.phone}</p> : null}
                          {!customer.email && !customer.phone ? <p>—</p> : null}
                        </div>
                      </td>
                      <td className="px-5 py-4">
                        {customer.projects.length ? (
                          <div className="flex flex-wrap gap-1">
                            {customer.projects.slice(0, 2).map((project) => (
                              <Badge key={project.id} tone="slate">
                                {project.name}
                              </Badge>
                            ))}
                            {customer.projects.length > 2 ? (
                              <Badge tone="slate">+{customer.projects.length - 2}</Badge>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">Not linked</span>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        <CustomerStatusBadge status={customer.status} />
                      </td>
                      <td className="px-5 py-4 text-[11px] text-slate-500">
                        {formatDate(customer.createdAt)}
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-1">
                          <button
                            onClick={() => openEdit(customer)}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                            title="Edit customer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() =>
                              setConfirmCustomer({
                                customer,
                                action: customer.status === 'ARCHIVED' ? 'restore' : 'archive',
                              })
                            }
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                            title={customer.status === 'ARCHIVED' ? 'Restore customer' : 'Archive customer'}
                          >
                            {customer.status === 'ARCHIVED' ? (
                              <RotateCcw className="h-3.5 w-3.5" />
                            ) : (
                              <Archive className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {customersQuery.data.pagination.totalPages > 1 ? (
            <div className="mt-5 flex items-center justify-between text-xs text-slate-500">
              <span>
                {customersQuery.data.pagination.total} customers · page{' '}
                {customersQuery.data.pagination.page} of {customersQuery.data.pagination.totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page === 1}
                  onClick={() => setPage((value) => Math.max(1, value - 1))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page >= customersQuery.data.pagination.totalPages}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <EmptyState
          icon={<UsersRound className="h-5 w-5" />}
          title={search ? 'No customers match your search' : 'No customers yet'}
          description={
            search
              ? 'Try a different search term or status filter.'
              : 'Add your first customer and link them to the projects you deliver.'
          }
          action={
            !search ? (
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4" />
                Add customer
              </Button>
            ) : undefined
          }
        />
      )}

      <Modal
        open={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        title={editing ? 'Edit customer' : 'Add customer'}
        description="Customer records are private to your organization."
        size="lg"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setFormOpen(false);
                setEditing(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="customer-form"
              loading={isSubmitting || saveMutation.isPending}
            >
              {editing ? 'Save changes' : 'Add customer'}
            </Button>
          </>
        }
      >
        <form
          id="customer-form"
          className="space-y-4"
          onSubmit={handleSubmit((values) => saveMutation.mutate(values))}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Customer name" htmlFor="customer-name" error={errors.name?.message} required>
              <Input id="customer-name" placeholder="Priya Nair" {...register('name')} />
            </Field>
            <Field label="Company" htmlFor="customer-company" error={errors.company?.message}>
              <Input id="customer-company" placeholder="Acme Labs" {...register('company')} />
            </Field>
            <Field label="Email" htmlFor="customer-email" error={errors.email?.message}>
              <Input
                id="customer-email"
                type="email"
                placeholder="priya@acme.io"
                {...register('email')}
              />
            </Field>
            <Field label="Phone" htmlFor="customer-phone" error={errors.phone?.message}>
              <Input id="customer-phone" placeholder="+91 98200 11001" {...register('phone')} />
            </Field>
          </div>

          <Field label="Notes" htmlFor="customer-notes" error={errors.notes?.message}>
            <Textarea
              id="customer-notes"
              placeholder="Relationship context, renewal dates, preferences…"
              {...register('notes')}
            />
          </Field>

          <div>
            <p className="label">Linked projects</p>
            <div className="grid max-h-40 gap-2 overflow-y-auto rounded-xl border border-slate-200 p-2 sm:grid-cols-2">
              {projects.length ? (
                projects.map((project) => {
                  const checked = projectIds.includes(project.id);
                  return (
                    <label
                      key={project.id}
                      className={cn(
                        'flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition',
                        checked
                          ? 'border-brand-200 bg-brand-50/60 font-semibold text-brand-800'
                          : 'border-transparent text-slate-600 hover:bg-slate-50',
                      )}
                    >
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                        checked={checked}
                        onChange={(event) =>
                          setProjectIds((current) =>
                            event.target.checked
                              ? [...current, project.id]
                              : current.filter((id) => id !== project.id),
                          )
                        }
                      />
                      <span className="truncate">{project.name}</span>
                    </label>
                  );
                })
              ) : (
                <p className="col-span-2 px-2 py-1 text-xs text-slate-400">
                  No active projects available.
                </p>
              )}
            </div>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(confirmCustomer)}
        onClose={() => setConfirmCustomer(null)}
        size="sm"
        title={
          confirmCustomer?.action === 'archive' ? 'Archive this customer?' : 'Restore this customer?'
        }
        description={
          confirmCustomer?.action === 'archive'
            ? 'Archived customers are hidden from the active list. You can restore them at any time.'
            : 'The customer will appear in the active list again.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmCustomer(null)}>
              Cancel
            </Button>
            <Button
              variant={confirmCustomer?.action === 'archive' ? 'danger' : 'primary'}
              loading={statusMutation.isPending}
              onClick={() =>
                confirmCustomer &&
                statusMutation.mutate({
                  customer: confirmCustomer.customer,
                  action: confirmCustomer.action,
                })
              }
            >
              {confirmCustomer?.action === 'archive' ? 'Archive customer' : 'Restore customer'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          <span className="font-semibold text-slate-900">{confirmCustomer?.customer.name}</span>
          {confirmCustomer?.action === 'archive'
            ? ' will be moved to the archive.'
            : ' will be restored to your active customers.'}
        </p>
      </Modal>
    </div>
  );
}
