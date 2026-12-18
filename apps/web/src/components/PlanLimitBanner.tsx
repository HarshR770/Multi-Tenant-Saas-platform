import { AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ApiClientError } from '../lib/api';

export function PlanLimitBanner({ error }: { error: unknown }) {
  if (!error) return null;
  const err = error instanceof ApiClientError ? error : null;
  const message = err ? err.message : error instanceof Error ? error.message : 'Operation failed';
  const isPlanLimit = err?.code?.startsWith('PLAN_');

  return (
    <div
      role="alert"
      className={`rounded-xl border p-4 flex items-start justify-between gap-4 ${
        isPlanLimit
          ? 'bg-amber-50 border-amber-300 text-amber-900'
          : 'bg-rose-50 border-rose-200 text-rose-900'
      }`}
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
        <div>
          <div className="font-semibold text-sm">
            {isPlanLimit ? 'Subscription Plan Limit Reached' : 'Action Failed'}
          </div>
          <p className="text-sm mt-0.5">{message}</p>
        </div>
      </div>
      {isPlanLimit && (
        <Link
          to="/billing"
          className="shrink-0 px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 transition"
        >
          Upgrade Plan
        </Link>
      )}
    </div>
  );
}
