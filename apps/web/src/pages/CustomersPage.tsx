import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { PlanLimitBanner } from '../components/PlanLimitBanner';

interface Customer {
  id: string;
  name: string;
  email: string | null;
  company: string | null;
  phone: string | null;
  status: 'ACTIVE' | 'ARCHIVED';
  projects: Array<{ id: string; name: string }>;
}

export function CustomersPage() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValues, setEditValues] = useState({ name: '', email: '', company: '' });
  const [error, setError] = useState<unknown>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['customers'],
    queryFn: () => apiFetch<{ items: Customer[] }>('/customers?limit=100'),
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['customers'] });
    void queryClient.invalidateQueries({ queryKey: ['customers-select'] });
  };

  const createMutation = useMutation({
    mutationFn: (payload: { name: string; email?: string; company?: string }) =>
      apiFetch('/customers', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      setName('');
      setEmail('');
      setCompany('');
      setError(null);
      invalidate();
    },
    onError: (err) => setError(err),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Record<string, unknown> }) =>
      apiFetch(`/customers/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    onSuccess: () => {
      setEditingId(null);
      setError(null);
      invalidate();
    },
    onError: (err) => setError(err),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/customers/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setError(null);
      invalidate();
    },
    onError: (err) => setError(err),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Customers</h1>
        <p className="text-sm text-slate-500 mt-1">
          Organization-scoped customer records, status management, and linked projects
        </p>
      </div>

      <PlanLimitBanner error={error} />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          createMutation.mutate({ name, email, company });
        }}
        className="bg-white rounded-2xl border border-purple-100 p-5 shadow-sm grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
      >
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Contact Name</label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Priya Sharma"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Email</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="priya@client.com"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Company</label>
          <input
            type="text"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            placeholder="Northwind Labs"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
          />
        </div>
        <button
          type="submit"
          disabled={createMutation.isPending}
          className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-purple-600 to-violet-600 text-white text-sm font-semibold hover:from-purple-700 hover:to-violet-700"
        >
          <Plus className="h-4 w-4" />
          Add Customer
        </button>
      </form>

      {isLoading ? (
        <div className="text-sm text-slate-500">Loading customers...</div>
      ) : (
        <div className="bg-white rounded-2xl border border-purple-100 shadow-sm overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-purple-50/50 border-b border-purple-100 text-xs uppercase text-purple-800/70">
              <tr>
                <th className="py-3 px-4">Name</th>
                <th className="py-3 px-4">Company</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Linked Projects</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {data?.items.map((c) => {
                const isEditing = editingId === c.id;
                return (
                  <tr key={c.id} className="hover:bg-purple-50/30">
                    <td className="py-3 px-4 font-medium text-slate-900">
                      {isEditing ? (
                        <input
                          value={editValues.name}
                          onChange={(e) => setEditValues({ ...editValues, name: e.target.value })}
                          className="rounded border border-purple-300 px-2 py-1 text-sm w-full"
                        />
                      ) : (
                        c.name
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {isEditing ? (
                        <input
                          value={editValues.company}
                          onChange={(e) => setEditValues({ ...editValues, company: e.target.value })}
                          className="rounded border border-purple-300 px-2 py-1 text-sm w-full"
                        />
                      ) : (
                        c.company || '—'
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {isEditing ? (
                        <input
                          value={editValues.email}
                          onChange={(e) => setEditValues({ ...editValues, email: e.target.value })}
                          className="rounded border border-purple-300 px-2 py-1 text-sm w-full"
                        />
                      ) : (
                        c.email || '—'
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                          c.status === 'ACTIVE'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {c.projects.length > 0 ? c.projects.map((p) => p.name).join(', ') : 'None'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      {isEditing ? (
                        <>
                          <button
                            onClick={() =>
                              updateMutation.mutate({ id: c.id, payload: editValues })
                            }
                            className="text-emerald-600 hover:text-emerald-800"
                            title="Save"
                          >
                            <Check className="h-4 w-4 inline" />
                          </button>
                          <button
                            onClick={() => setEditingId(null)}
                            className="text-slate-500 hover:text-slate-700"
                            title="Cancel"
                          >
                            <X className="h-4 w-4 inline" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={() => {
                              setEditingId(c.id);
                              setEditValues({
                                name: c.name,
                                email: c.email || '',
                                company: c.company || '',
                              });
                            }}
                            className="text-purple-600 hover:text-purple-800"
                            title="Edit customer"
                          >
                            <Pencil className="h-4 w-4 inline" />
                          </button>
                          <button
                            onClick={() =>
                              updateMutation.mutate({
                                id: c.id,
                                payload: { status: c.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE' },
                              })
                            }
                            className="text-slate-600 hover:text-purple-700"
                            title={c.status === 'ACTIVE' ? 'Archive customer' : 'Restore customer'}
                          >
                            {c.status === 'ACTIVE' ? (
                              <Archive className="h-4 w-4 inline" />
                            ) : (
                              <ArchiveRestore className="h-4 w-4 inline" />
                            )}
                          </button>
                          <button
                            onClick={() => deleteMutation.mutate(c.id)}
                            className="text-rose-600 hover:text-rose-800"
                            title="Delete customer"
                          >
                            <Trash2 className="h-4 w-4 inline" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
              {data?.items.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No customer records yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
