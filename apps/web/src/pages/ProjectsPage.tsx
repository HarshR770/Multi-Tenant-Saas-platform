import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, Plus, Trash2, UserPlus, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { PlanLimitBanner } from '../components/PlanLimitBanner';

interface Project {
  id: string;
  name: string;
  description: string | null;
  status: 'ACTIVE' | 'ARCHIVED';
  customer: { id: string; name: string; company: string | null } | null;
  members: Array<{ userId: string; user: { id: string; name: string; email: string } }>;
  _count: { tasks: number };
}

interface Customer {
  id: string;
  name: string;
  company: string | null;
}

interface MemberOption {
  userId: string;
  name: string;
  email: string;
}

export function ProjectsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canManage = user && ['OWNER', 'ADMIN', 'MANAGER'].includes(user.role);
  const canDelete = user && ['OWNER', 'ADMIN'].includes(user.role);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'ARCHIVED'>('ALL');
  const [assignMemberId, setAssignMemberId] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState<unknown>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['projects', statusFilter],
    queryFn: () => {
      const qs = statusFilter === 'ALL' ? '?limit=50' : `?limit=50&status=${statusFilter}`;
      return apiFetch<{ items: Project[] }>(`/projects${qs}`);
    },
  });

  const { data: customersData } = useQuery({
    queryKey: ['customers-select'],
    queryFn: () => apiFetch<{ items: Customer[] }>('/customers?limit=100'),
    enabled: Boolean(canManage),
  });

  const { data: membersData } = useQuery({
    queryKey: ['members-select'],
    queryFn: () => apiFetch<{ members: MemberOption[] }>('/organization/members'),
    enabled: Boolean(canManage),
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['projects'] });
    void queryClient.invalidateQueries({ queryKey: ['projects-select'] });
    void queryClient.invalidateQueries({ queryKey: ['organization-summary'] });
  };

  const createMutation = useMutation({
    mutationFn: (payload: { name: string; description?: string; customerId?: string | null }) =>
      apiFetch('/projects', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      setName('');
      setDescription('');
      setCustomerId('');
      setActionError(null);
      invalidateAll();
    },
    onError: (err) => setActionError(err),
  });

  const toggleArchiveMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'ARCHIVED' }) =>
      apiFetch(`/projects/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: () => {
      setActionError(null);
      invalidateAll();
    },
    onError: (err) => setActionError(err),
  });

  const assignMemberMutation = useMutation({
    mutationFn: ({ projectId, userId }: { projectId: string; userId: string }) =>
      apiFetch(`/projects/${projectId}/members`, {
        method: 'POST',
        body: JSON.stringify({ userId }),
      }),
    onSuccess: () => {
      setActionError(null);
      invalidateAll();
    },
    onError: (err) => setActionError(err),
  });

  const removeMemberMutation = useMutation({
    mutationFn: ({ projectId, userId }: { projectId: string; userId: string }) =>
      apiFetch(`/projects/${projectId}/members/${userId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setActionError(null);
      invalidateAll();
    },
    onError: (err) => setActionError(err),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/projects/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setActionError(null);
      invalidateAll();
    },
    onError: (err) => setActionError(err),
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    createMutation.mutate({
      name,
      description: description || undefined,
      customerId: customerId || null,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Projects</h1>
          <p className="text-sm text-slate-500 mt-1">
            {user?.role === 'MEMBER'
              ? 'Showing projects assigned to you'
              : 'Manage organization projects, linked customers, and assigned teammates'}
          </p>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'ARCHIVED')}
          className="rounded-xl border border-purple-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
        >
          <option value="ALL">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="ARCHIVED">Archived</option>
        </select>
      </div>

      <PlanLimitBanner error={actionError} />

      {canManage && (
        <form
          onSubmit={handleCreate}
          className="bg-white rounded-2xl border border-purple-100 p-5 shadow-sm grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Project Name</label>
            <input
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Q4 Onboarding Rollout"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Description</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional summary"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Linked Customer</label>
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
            >
              <option value="">None</option>
              {customersData?.items.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.company ? `(${c.company})` : ''}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={createMutation.isPending}
            className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-purple-600 to-violet-600 text-white text-sm font-semibold hover:from-purple-700 hover:to-violet-700 disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            {createMutation.isPending ? 'Creating...' : 'New Project'}
          </button>
        </form>
      )}

      {isLoading ? (
        <div className="text-sm text-slate-500">Loading projects...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data?.items.map((project) => (
            <div
              key={project.id}
              className="bg-white rounded-2xl border border-purple-100 p-5 shadow-sm flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold text-slate-900">{project.name}</h3>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${
                      project.status === 'ACTIVE'
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {project.status}
                  </span>
                </div>
                {project.description && (
                  <p className="text-sm text-slate-600 mt-1.5">{project.description}</p>
                )}

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {project.members.map((pm) => (
                    <span
                      key={pm.userId}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-purple-50 text-purple-800 border border-purple-200"
                    >
                      {pm.user.name}
                      {canManage && (
                        <button
                          onClick={() =>
                            removeMemberMutation.mutate({ projectId: project.id, userId: pm.userId })
                          }
                          title="Unassign member"
                          className="hover:text-rose-600"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>

                {canManage && membersData && (
                  <div className="mt-3 flex gap-2">
                    <select
                      value={assignMemberId[project.id] || ''}
                      onChange={(e) =>
                        setAssignMemberId((prev) => ({ ...prev, [project.id]: e.target.value }))
                      }
                      className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs bg-slate-50"
                    >
                      <option value="">Assign teammate...</option>
                      {membersData.members
                        .filter((m) => !project.members.some((pm) => pm.userId === m.userId))
                        .map((m) => (
                          <option key={m.userId} value={m.userId}>
                            {m.name}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      disabled={!assignMemberId[project.id]}
                      onClick={() => {
                        const userId = assignMemberId[project.id];
                        if (!userId) return;
                        assignMemberMutation.mutate({ projectId: project.id, userId });
                        setAssignMemberId((prev) => ({ ...prev, [project.id]: '' }));
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-100 text-purple-800 text-xs font-medium hover:bg-purple-200 disabled:opacity-50"
                    >
                      <UserPlus className="h-3.5 w-3.5" /> Assign
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs text-slate-500">
                <div className="flex items-center gap-3">
                  <span>{project._count.tasks} tasks</span>
                  {project.customer && <span>Customer: {project.customer.name}</span>}
                </div>
                <div className="flex items-center gap-3">
                  {canManage && (
                    <button
                      onClick={() =>
                        toggleArchiveMutation.mutate({
                          id: project.id,
                          status: project.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE',
                        })
                      }
                      className="text-purple-700 hover:text-purple-900 inline-flex items-center gap-1 font-medium"
                    >
                      {project.status === 'ACTIVE' ? (
                        <>
                          <Archive className="h-3.5 w-3.5" /> Archive
                        </>
                      ) : (
                        <>
                          <ArchiveRestore className="h-3.5 w-3.5" /> Restore
                        </>
                      )}
                    </button>
                  )}
                  {canDelete && (
                    <button
                      onClick={() => deleteMutation.mutate(project.id)}
                      className="text-rose-600 hover:text-rose-800 inline-flex items-center gap-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
          {data?.items.length === 0 && (
            <div className="col-span-full bg-white rounded-2xl border border-dashed border-purple-200 p-8 text-center text-sm text-slate-500">
              No projects found.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
