import { useQuery } from '@tanstack/react-query';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { Lock, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';

interface OrgSummaryResponse {
  organization: { id: string; name: string };
  plan: {
    code: string;
    name: string;
    seatLimit: number;
    projectLimit: number | null;
    apiRequestLimit: number;
    entitlements: string[];
  };
  usage: {
    seatsUsed: number;
    seatLimit: number;
    projectsUsed: number;
    projectLimit: number | null;
    apiRequestsUsed: number;
    apiRequestLimit: number;
  };
}

interface AnalyticsOverview {
  tasksByStatus: { TODO: number; IN_PROGRESS: number; DONE: number };
  advancedAnalyticsEnabled: boolean;
  advancedMetrics: {
    tasksByPriority: Array<{ priority: string; count: number }>;
  } | null;
}

function UsageCard({
  title,
  used,
  limit,
}: {
  title: string;
  used: number;
  limit: number | null;
}) {
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 20;
  const nearLimit = limit ? used / limit >= 0.85 : false;

  return (
    <div className="bg-white rounded-2xl border border-purple-100 p-5 shadow-sm">
      <div className="text-xs font-semibold uppercase tracking-wider text-purple-600/80">{title}</div>
      <div className="mt-2 flex items-baseline gap-2">
        <span className="text-2xl font-bold text-slate-900">{used.toLocaleString()}</span>
        <span className="text-sm text-slate-500">
          / {limit === null ? 'Unlimited' : limit.toLocaleString()}
        </span>
      </div>
      <div className="mt-3 h-2 w-full rounded-full bg-purple-100/70 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${
            nearLimit ? 'bg-amber-500' : 'bg-gradient-to-r from-purple-600 to-violet-600'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const canViewAnalytics = user && ['OWNER', 'ADMIN', 'MANAGER'].includes(user.role);

  const { data: orgData } = useQuery({
    queryKey: ['organization-summary'],
    queryFn: () => apiFetch<OrgSummaryResponse>('/organization'),
  });

  const { data: analytics } = useQuery({
    queryKey: ['analytics-overview'],
    queryFn: () => apiFetch<AnalyticsOverview>('/analytics/overview'),
    enabled: Boolean(canViewAnalytics),
  });

  const chartData = analytics
    ? [
        { name: 'To Do', count: analytics.tasksByStatus.TODO, color: '#94a3b8' },
        { name: 'In Progress', count: analytics.tasksByStatus.IN_PROGRESS, color: '#7c3aed' },
        { name: 'Done', count: analytics.tasksByStatus.DONE, color: '#10b981' },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Workspace Overview</h1>
          <p className="text-sm text-slate-500 mt-1">
            Monitor plan limits, team seats, and project execution{' '}
            {orgData?.organization.name ? `for ${orgData.organization.name}` : 'across your workspace'}
          </p>
        </div>
        {user?.role === 'OWNER' && (
          <Link
            to="/billing"
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-violet-600 text-white text-sm font-semibold hover:from-purple-700 hover:to-violet-700 transition shadow-sm"
          >
            Manage Plan ({orgData?.plan.name || 'Free'})
          </Link>
        )}
      </div>

      {orgData && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <UsageCard title="Seats Used" used={orgData.usage.seatsUsed} limit={orgData.usage.seatLimit} />
          <UsageCard
            title="Active Projects"
            used={orgData.usage.projectsUsed}
            limit={orgData.usage.projectLimit}
          />
          <UsageCard
            title="Monthly API Requests"
            used={orgData.usage.apiRequestsUsed}
            limit={orgData.usage.apiRequestLimit}
          />
        </div>
      )}

      {canViewAnalytics ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-purple-100 p-6 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900 mb-4">Task Status Distribution</h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Bar dataKey="count" radius={[8, 8, 0, 0]}>
                    {chartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-purple-100 p-6 shadow-sm flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-purple-600" />
                  Advanced Analytics
                </h2>
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-purple-50 text-purple-700 font-medium border border-purple-200">
                  ADVANCED_ANALYTICS
                </span>
              </div>

              {analytics?.advancedAnalyticsEnabled ? (
                <div className="space-y-3 mt-4">
                  <p className="text-sm text-slate-600">Task Priority Breakdown across your workspace:</p>
                  {analytics.advancedMetrics?.tasksByPriority.map((item) => (
                    <div
                      key={item.priority}
                      className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-purple-50/60 border border-purple-100"
                    >
                      <span className="text-sm font-medium text-slate-700">{item.priority}</span>
                      <span className="text-sm font-bold text-purple-700">{item.count} tasks</span>
                    </div>
                  ))}
                  {(!analytics.advancedMetrics?.tasksByPriority ||
                    analytics.advancedMetrics.tasksByPriority.length === 0) && (
                    <p className="text-sm text-slate-400">No tasks recorded yet.</p>
                  )}
                </div>
              ) : (
                <div className="mt-6 rounded-xl border border-dashed border-purple-200 bg-purple-50/40 p-6 text-center">
                  <Lock className="h-7 w-7 text-purple-400 mx-auto mb-2" />
                  <div className="font-semibold text-sm text-slate-800">
                    Advanced Analytics Locked
                  </div>
                  <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                    Your current plan does not grant the ADVANCED_ANALYTICS entitlement. Upgrade to
                    Professional to unlock priority &amp; velocity breakdowns.
                  </p>
                  {user?.role === 'OWNER' && (
                    <Link
                      to="/billing"
                      className="inline-block mt-4 px-4 py-2 rounded-lg bg-gradient-to-r from-purple-600 to-violet-600 text-white text-xs font-semibold hover:from-purple-700 hover:to-violet-700"
                    >
                      View Upgrade Options
                    </Link>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-purple-100 p-6">
          <h2 className="text-base font-semibold text-slate-900">Your Workspace</h2>
          <p className="text-sm text-slate-600 mt-1">
            Use the Projects and Tasks tabs to view your assigned projects and update your task statuses.
          </p>
        </div>
      )}
    </div>
  );
}
