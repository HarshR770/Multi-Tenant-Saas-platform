import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Trash2, UserPlus } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Role } from '../types';
import { PlanLimitBanner } from '../components/PlanLimitBanner';

interface Member {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: Role;
}

interface Invitation {
  id: string;
  email: string;
  role: Role;
  token: string;
}

export function TeamPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canInvite = user && ['OWNER', 'ADMIN'].includes(user.role);
  const isOwner = user?.role === 'OWNER';

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('MEMBER');
  const [lastInviteLink, setLastInviteLink] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  const { data } = useQuery({
    queryKey: ['org-members'],
    queryFn: () =>
      apiFetch<{ members: Member[]; invitations: Invitation[] }>('/organization/members'),
  });

  const inviteMutation = useMutation({
    mutationFn: (payload: { email: string; role: Role }) =>
      apiFetch<{ invitation: Invitation; inviteLink: string }>('/organization/invitations', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setEmail('');
      setError(null);
      setLastInviteLink(`${window.location.origin}${res.inviteLink}`);
      void queryClient.invalidateQueries({ queryKey: ['org-members'] });
      void queryClient.invalidateQueries({ queryKey: ['organization-summary'] });
    },
    onError: (err) => setError(err),
  });

  const changeRoleMutation = useMutation({
    mutationFn: ({ userId, nextRole }: { userId: string; nextRole: Role }) =>
      apiFetch(`/organization/members/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      }),
    onSuccess: () => {
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ['org-members'] });
    },
    onError: (err) => setError(err),
  });

  const removeMemberMutation = useMutation({
    mutationFn: (userId: string) =>
      apiFetch(`/organization/members/${userId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ['org-members'] });
      void queryClient.invalidateQueries({ queryKey: ['organization-summary'] });
    },
    onError: (err) => setError(err),
  });

  const revokeInviteMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/organization/invitations/${id}`, { method: 'DELETE' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['org-members'] }),
    onError: (err) => setError(err),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Team & Role Management</h1>
        <p className="text-sm text-slate-500 mt-1">
          Invite teammates and enforce organization role permissions
        </p>
      </div>

      <PlanLimitBanner error={error} />

      {lastInviteLink && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 flex items-center justify-between gap-4">
          <div className="text-sm text-emerald-900 min-w-0">
            <div className="font-semibold">Invitation Created!</div>
            <div className="font-mono text-xs truncate mt-0.5">{lastInviteLink}</div>
          </div>
          <button
            onClick={() => void navigator.clipboard.writeText(lastInviteLink)}
            className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium"
          >
            <Copy className="h-3.5 w-3.5" /> Copy Invite Link
          </button>
        </div>
      )}

      {canInvite && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            inviteMutation.mutate({ email, role });
          }}
          className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
        >
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Teammate Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="teammate@acme.io"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Role</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="ADMIN">Admin</option>
              <option value="MANAGER">Manager</option>
              <option value="MEMBER">Member</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={inviteMutation.isPending}
            className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
          >
            <UserPlus className="h-4 w-4" />
            Invite Member
          </button>
        </form>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 font-semibold text-sm text-slate-800">
          Active Members ({data?.members.length ?? 0})
        </div>
        <table className="w-full text-left border-collapse">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="py-3 px-4">Name</th>
              <th className="py-3 px-4">Email</th>
              <th className="py-3 px-4">Role</th>
              {canInvite && <th className="py-3 px-4 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {data?.members.map((m) => (
              <tr key={m.id}>
                <td className="py-3 px-4 font-medium text-slate-900">{m.name}</td>
                <td className="py-3 px-4 text-slate-600">{m.email}</td>
                <td className="py-3 px-4">
                  {isOwner && m.userId !== user?.id ? (
                    <select
                      value={m.role}
                      onChange={(e) =>
                        changeRoleMutation.mutate({
                          userId: m.userId,
                          nextRole: e.target.value as Role,
                        })
                      }
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium bg-white"
                    >
                      <option value="OWNER">OWNER</option>
                      <option value="ADMIN">ADMIN</option>
                      <option value="MANAGER">MANAGER</option>
                      <option value="MEMBER">MEMBER</option>
                    </select>
                  ) : (
                    <span className="px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700">
                      {m.role}
                    </span>
                  )}
                </td>
                {canInvite && (
                  <td className="py-3 px-4 text-right">
                    {m.userId !== user?.id && m.role !== 'OWNER' && (
                      <button
                        onClick={() => removeMemberMutation.mutate(m.userId)}
                        className="text-rose-600 hover:text-rose-800"
                        title="Remove member"
                      >
                        <Trash2 className="h-4 w-4 inline" />
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {canInvite && data && data.invitations.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 font-semibold text-sm text-slate-800">
            Pending Invitations
          </div>
          <div className="divide-y divide-slate-100">
            {data.invitations.map((inv) => (
              <div key={inv.id} className="px-5 py-3 flex items-center justify-between text-sm">
                <div>
                  <span className="font-medium text-slate-900">{inv.email}</span>
                  <span className="ml-2 text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                    {inv.role}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() =>
                      void navigator.clipboard.writeText(
                        `${window.location.origin}/accept-invite?token=${inv.token}`
                      )
                    }
                    className="text-xs text-indigo-600 hover:underline"
                  >
                    Copy Link
                  </button>
                  <button
                    onClick={() => revokeInviteMutation.mutate(inv.id)}
                    className="text-xs text-rose-600 hover:underline"
                  >
                    Revoke
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
