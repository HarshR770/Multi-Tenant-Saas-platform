import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { PlanLimitBanner } from '../components/PlanLimitBanner';

interface Project {
  id: string;
  name: string;
  description: string | null;
  status: 'ACTIVE' | 'ARCHIVED';
  customer: { id: string; name: string; company: string | null } | null;
  _count: { tasks: number };
}

interface Customer {
  id: string;
  name: string;
  company: string | null;
}

export function ProjectsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canCreate = user && ['OWNER', 'ADMIN', 'MANAGER'].includes(user.role);
  const canDelete = user && ['OWNER', 'ADMIN'].includes(user.role);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [actionError, setActionError] = useState<unknown>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiFetch<{ items: Project[] }>('/projects?limit=50'),
  });

  const { data: customersData } = useQuery({
    queryKey: ['customers-select'],
    queryFn: () => apiFetch<{ items: Customer[] }>('/customers?limit=100'),
    enabled: Boolean(canCreate),
  });

  const createMutation = useMutation({
    mutationFn: (payload: { name: string; description?: string; customerId?: string | null }) =>
      apiFetch('/projects', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      setName('');
      setDescription('');
      setCustomerId('');
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['organization-summary'] });
    },
    onError: (err) => setActionError(err),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/projects/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['organization-summary'] });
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
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Projects</h1>
        <p className="text-sm text-slate-500 mt-1">
          {user?.role === 'MEMBER'
            ? 'Showing projects assigned to you'
            : 'Manage organization projects and linked customers'}
        </p>
      </div>

      <PlanLimitBanner error={actionError} />

      {canCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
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
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Description</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional summary"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Linked Customer</label>
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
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
            className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-60"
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
              className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold text-slate-900">{project.name}</h3>
                  <span className="px-2 py-0.5 rounded text-xs font-medium bg-emerald-50 text-emerald-700">
                    {project.status}
                  </span>
                </div>
                {project.description && (
                  <p className="text-sm text-slate-600 mt-1.5">{project.description}</p>
                )}
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs text-slate-500">
                <div className="flex items-center gap-3">
                  <span>{project._count.tasks} tasks</span>
                  {project.customer && <span>Customer: {project.customer.name}</span>}
                </div>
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
          ))}
          {data?.items.length === 0 && (
            <div className="col-span-full bg-white rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
              No projects found.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
