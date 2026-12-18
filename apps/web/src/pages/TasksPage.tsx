import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { PaginationMeta, TaskPriority, TaskStatus } from '../types';
import { PlanLimitBanner } from '../components/PlanLimitBanner';

interface Task {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  project: { id: string; name: string };
  assignee: { id: string; name: string; email: string } | null;
}

interface ProjectOption {
  id: string;
  name: string;
}

interface MemberOption {
  userId: string;
  name: string;
  email: string;
}

export function TasksPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canCreate = user && ['OWNER', 'ADMIN', 'MANAGER'].includes(user.role);

  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('MEDIUM');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState<unknown>(null);

  const { data: tasksData, isLoading } = useQuery({
    queryKey: ['tasks', page, statusFilter],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: '20' });
      if (statusFilter) params.set('status', statusFilter);
      return apiFetch<{ items: Task[]; pagination: PaginationMeta }>(`/tasks?${params}`);
    },
  });

  const { data: projectsData } = useQuery({
    queryKey: ['projects-select'],
    queryFn: () => apiFetch<{ items: ProjectOption[] }>('/projects?limit=100'),
    enabled: Boolean(canCreate),
  });

  const { data: membersData } = useQuery({
    queryKey: ['members-select'],
    queryFn: () => apiFetch<{ members: MemberOption[] }>('/organization/members'),
    enabled: Boolean(canCreate),
  });

  const createMutation = useMutation({
    mutationFn: (payload: {
      title: string;
      projectId: string;
      assigneeId?: string | null;
      priority: TaskPriority;
    }) => apiFetch('/tasks', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      setTitle('');
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      void queryClient.invalidateQueries({ queryKey: ['analytics-overview'] });
    },
    onError: (err) => setError(err),
  });

  const updateTaskMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Record<string, unknown> }) =>
      apiFetch(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    onSuccess: () => {
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      void queryClient.invalidateQueries({ queryKey: ['analytics-overview'] });
    },
    onError: (err) => setError(err),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/tasks/${id}`, { method: 'DELETE' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['tasks'] }),
    onError: (err) => setError(err),
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    createMutation.mutate({
      title,
      projectId,
      assigneeId: assigneeId || null,
      priority,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tasks</h1>
          <p className="text-sm text-slate-500 mt-1">
            {user?.role === 'MEMBER'
              ? 'View your assigned tasks and update their status'
              : 'Create, assign, and track tasks across your projects'}
          </p>
        </div>

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-purple-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
        >
          <option value="">All Statuses</option>
          <option value="TODO">To Do</option>
          <option value="IN_PROGRESS">In Progress</option>
          <option value="DONE">Done</option>
        </select>
      </div>

      <PlanLimitBanner error={error} />

      {canCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-white rounded-2xl border border-purple-100 p-5 shadow-sm grid grid-cols-1 md:grid-cols-5 gap-3 items-end"
        >
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-600 mb-1">Task Title</label>
            <input
              type="text"
              required
              minLength={2}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Configure webhook endpoint"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Project</label>
            <select
              required
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
            >
              <option value="">Select project...</option>
              {projectsData?.items.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Assignee</label>
            <select
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
            >
              <option value="">Unassigned</option>
              {membersData?.members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm bg-white"
            >
              <option value="LOW">Low</option>
              <option value="MEDIUM">Med</option>
              <option value="HIGH">High</option>
            </select>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-gradient-to-r from-purple-600 to-violet-600 text-white text-sm font-semibold hover:from-purple-700 hover:to-violet-700"
            >
              <Plus className="h-4 w-4" />
              Add
            </button>
          </div>
        </form>
      )}

      {isLoading ? (
        <div className="text-sm text-slate-500">Loading tasks...</div>
      ) : (
        <div className="bg-white rounded-2xl border border-purple-100 shadow-sm overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-purple-50/50 border-b border-purple-100 text-xs uppercase text-purple-800/70">
              <tr>
                <th className="py-3 px-4">Task</th>
                <th className="py-3 px-4">Project</th>
                <th className="py-3 px-4">Assignee</th>
                <th className="py-3 px-4">Priority</th>
                <th className="py-3 px-4">Status</th>
                {canCreate && <th className="py-3 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {tasksData?.items.map((task) => (
                <tr key={task.id} className="hover:bg-purple-50/30">
                  <td className="py-3 px-4 font-medium text-slate-900">{task.title}</td>
                  <td className="py-3 px-4 text-slate-600">{task.project.name}</td>
                  <td className="py-3 px-4 text-slate-600">
                    {canCreate && membersData ? (
                      <select
                        value={task.assignee?.id || ''}
                        onChange={(e) =>
                          updateTaskMutation.mutate({
                            id: task.id,
                            data: { assigneeId: e.target.value || null },
                          })
                        }
                        className="rounded-lg border border-slate-200 px-2 py-1 text-xs bg-white"
                      >
                        <option value="">Unassigned</option>
                        {membersData.members.map((m) => (
                          <option key={m.userId} value={m.userId}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    ) : task.assignee ? (
                      task.assignee.name
                    ) : (
                      'Unassigned'
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-purple-50 text-purple-800">
                      {task.priority}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <select
                      value={task.status}
                      onChange={(e) =>
                        updateTaskMutation.mutate({
                          id: task.id,
                          data: { status: e.target.value as TaskStatus },
                        })
                      }
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium bg-white focus:ring-2 focus:ring-purple-500"
                    >
                      <option value="TODO">To Do</option>
                      <option value="IN_PROGRESS">In Progress</option>
                      <option value="DONE">Done</option>
                    </select>
                  </td>
                  {canCreate && (
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => deleteMutation.mutate(task.id)}
                        className="text-rose-600 hover:text-rose-800"
                      >
                        <Trash2 className="h-4 w-4 inline" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {tasksData?.items.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No tasks found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          {tasksData && tasksData.pagination.totalPages > 1 && (
            <div className="px-4 py-3 border-t border-purple-100 flex items-center justify-between text-sm">
              <span className="text-slate-500">
                Page {tasksData.pagination.page} of {tasksData.pagination.totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="px-3 py-1 rounded-lg border border-purple-200 disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  disabled={page >= tasksData.pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3 py-1 rounded-lg border border-purple-200 disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
