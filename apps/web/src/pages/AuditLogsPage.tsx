import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { PaginationMeta } from '../types';

interface AuditLog {
  id: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export function AuditLogsPage() {
  const [page, setPage] = useState(1);
  const [actionFilter, setActionFilter] = useState('');
  const [actorEmail, setActorEmail] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['audit-logs', page, actionFilter, actorEmail],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: '15' });
      if (actionFilter) params.set('action', actionFilter);
      if (actorEmail.trim()) params.set('actorEmail', actorEmail.trim());
      return apiFetch<{ items: AuditLog[]; pagination: PaginationMeta }>(`/audit-logs?${params}`);
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Audit Logs</h1>
          <p className="text-sm text-slate-500 mt-1">
            Immutable security trail of role changes, invitations, and billing events
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={actorEmail}
            onChange={(e) => {
              setActorEmail(e.target.value);
              setPage(1);
            }}
            placeholder="Filter by actor email..."
            className="rounded-xl border border-purple-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
          />
          <select
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-purple-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
          >
            <option value="">All Actions</option>
            <option value="ORGANIZATION_CREATED">ORGANIZATION_CREATED</option>
            <option value="ORGANIZATION_UPDATED">ORGANIZATION_UPDATED</option>
            <option value="MEMBER_INVITED">MEMBER_INVITED</option>
            <option value="INVITATION_ACCEPTED">INVITATION_ACCEPTED</option>
            <option value="INVITATION_REVOKED">INVITATION_REVOKED</option>
            <option value="MEMBER_ROLE_CHANGED">MEMBER_ROLE_CHANGED</option>
            <option value="MEMBER_REMOVED">MEMBER_REMOVED</option>
            <option value="PROJECT_CREATED">PROJECT_CREATED</option>
            <option value="PROJECT_DELETED">PROJECT_DELETED</option>
            <option value="PLAN_CHANGED">PLAN_CHANGED</option>
            <option value="SUBSCRIPTION_CANCELLED">SUBSCRIPTION_CANCELLED</option>
            <option value="SUBSCRIPTION_PAYMENT_FAILED">SUBSCRIPTION_PAYMENT_FAILED</option>
          </select>
        </div>
      </div>

      {isLoading ? (
        <div className="text-sm text-slate-500">Loading audit logs...</div>
      ) : (
        <div className="bg-white rounded-2xl border border-purple-100 shadow-sm overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-purple-50/50 border-b border-purple-100 text-xs uppercase text-purple-800/70">
              <tr>
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Target</th>
                <th className="py-3 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {data?.items.map((log) => (
                <tr key={log.id} className="hover:bg-purple-50/30">
                  <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                  <td className="py-3 px-4 font-medium text-slate-900">{log.actorEmail}</td>
                  <td className="py-3 px-4">
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-mono bg-purple-50 text-purple-800">
                      {log.action}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-slate-600">{log.targetType}</td>
                  <td className="py-3 px-4 text-xs font-mono text-slate-500">
                    {JSON.stringify(log.metadata)}
                  </td>
                </tr>
              ))}
              {data?.items.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    No matching audit entries.
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          {data && data.pagination.totalPages > 1 && (
            <div className="px-4 py-3 border-t border-purple-100 flex items-center justify-between text-sm">
              <span className="text-slate-500">
                Page {data.pagination.page} of {data.pagination.totalPages}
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
                  disabled={page >= data.pagination.totalPages}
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
