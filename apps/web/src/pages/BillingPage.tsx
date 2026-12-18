import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CreditCard } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { PlanInfo } from '../types';
import { PlanLimitBanner } from '../components/PlanLimitBanner';

interface Invoice {
  id: string;
  stripeInvoiceId: string;
  amountPaid: number;
  currency: string;
  status: string;
  planCode: string;
  createdAt: string;
}

export function BillingPage() {
  const { user, plan: activePlan, subscriptionStatus, refreshMe } = useAuth();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const isOwner = user?.role === 'OWNER';
  const [error, setError] = useState<unknown>(null);

  const checkoutState = searchParams.get('checkout');

  const { data: plansData } = useQuery({
    queryKey: ['billing-plans'],
    queryFn: () =>
      apiFetch<{ plans: PlanInfo[]; stripeConfigured: boolean; stripeMockMode?: boolean }>(
        '/billing/plans'
      ),
  });

  const { data: invoicesData } = useQuery({
    queryKey: ['billing-invoices'],
    queryFn: () => apiFetch<{ items: Invoice[] }>('/billing/invoices'),
    enabled: isOwner,
  });

  const checkoutMutation = useMutation({
    mutationFn: (planCode: string) =>
      apiFetch<{ checkoutUrl: string }>('/billing/checkout', {
        method: 'POST',
        body: JSON.stringify({ planCode }),
      }),
    onSuccess: (res) => {
      if (res.checkoutUrl) {
        window.location.href = res.checkoutUrl;
      }
    },
    onError: (err) => setError(err),
  });

  const cancelMutation = useMutation({
    mutationFn: () => apiFetch('/billing/cancel', { method: 'POST' }),
    onSuccess: async () => {
      setError(null);
      await refreshMe();
      void queryClient.invalidateQueries({ queryKey: ['organization-summary'] });
    },
    onError: (err) => setError(err),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Subscription &amp; Billing</h1>
          <p className="text-sm text-slate-500 mt-1">
            Current Plan: <span className="font-semibold text-purple-700">{activePlan?.name}</span>{' '}
            ({subscriptionStatus || 'ACTIVE'})
          </p>
        </div>
        {isOwner && activePlan?.code !== 'FREE' && subscriptionStatus === 'ACTIVE' && (
          <button
            onClick={() => cancelMutation.mutate()}
            disabled={cancelMutation.isPending}
            className="px-4 py-2 rounded-lg border border-rose-300 text-rose-700 text-sm font-medium hover:bg-rose-50"
          >
            Cancel Subscription
          </button>
        )}
      </div>

      {checkoutState === 'success' && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-900">
          Checkout completed! Your new plan limits and entitlements are now active.
        </div>
      )}

      {checkoutState === 'failed' && (
        <div className="rounded-xl bg-amber-50 border border-amber-300 p-4 text-sm text-amber-900">
          Payment failed simulation recorded. Your subscription moved to <strong>PAST_DUE</strong>{' '}
          with a 7-day grace period before reverting to Free limits.
        </div>
      )}

      {!plansData?.stripeConfigured && !plansData?.stripeMockMode && (
        <div className="rounded-xl bg-slate-100 border border-slate-300 p-4 text-sm text-slate-700">
          Stripe test-mode keys are currently set to placeholders. Add your{' '}
          <code className="font-mono text-xs bg-white px-1.5 py-0.5 rounded">STRIPE_SECRET_KEY</code>{' '}
          and{' '}
          <code className="font-mono text-xs bg-white px-1.5 py-0.5 rounded">
            STRIPE_WEBHOOK_SECRET
          </code>{' '}
          to <code className="font-mono text-xs">.env</code> to enable live Stripe test checkout.
        </div>
      )}

      {!plansData?.stripeConfigured && plansData?.stripeMockMode && (
        <div className="rounded-xl bg-purple-50 border border-purple-200 p-4 text-sm text-purple-900">
          Running in <strong>Stripe Test-Mode Sandbox Simulator</strong> (
          <code className="font-mono text-xs">STRIPE_MOCK_MODE=true</code>). Upgrading runs through
          our simulated Stripe checkout &amp; webhook processor immediately.
        </div>
      )}

      <PlanLimitBanner error={error} />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {plansData?.plans.map((p) => {
          const isCurrent = p.code === activePlan?.code;
          return (
            <div
              key={p.code}
              className={`bg-white rounded-2xl border p-6 shadow-sm flex flex-col justify-between ${
                isCurrent ? 'border-purple-600 ring-2 ring-purple-600/20' : 'border-purple-100'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-bold text-slate-900">{p.name}</h3>
                  {isCurrent && (
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-100 text-purple-800">
                      Current
                    </span>
                  )}
                </div>
                <div className="mt-3 text-3xl font-bold text-slate-900">
                  ₹{p.priceInrMonthly}
                  <span className="text-sm font-normal text-slate-500">/mo</span>
                </div>
                <ul className="mt-5 space-y-2.5 text-sm text-slate-600">
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-purple-600" />
                    Up to {p.seatLimit} team seats
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-purple-600" />
                    {p.projectLimit === null ? 'Unlimited projects' : `Up to ${p.projectLimit} projects`}
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-purple-600" />
                    {p.apiRequestLimit.toLocaleString()} API requests / month
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-purple-600" />
                    {p.entitlements.includes('ADVANCED_ANALYTICS')
                      ? 'Advanced Analytics included'
                      : 'Standard workspace analytics'}
                  </li>
                </ul>
              </div>

              <div className="mt-6">
                {isCurrent ? (
                  <button
                    disabled
                    className="w-full py-2.5 rounded-lg bg-purple-50 text-purple-500 text-sm font-semibold"
                  >
                    Active Plan
                  </button>
                ) : p.code === 'FREE' ? (
                  <button
                    disabled
                    className="w-full py-2.5 rounded-lg border border-slate-200 text-slate-400 text-sm font-medium"
                  >
                    Default Tier
                  </button>
                ) : isOwner ? (
                  <button
                    onClick={() => checkoutMutation.mutate(p.code)}
                    disabled={checkoutMutation.isPending}
                    className="w-full py-2.5 rounded-lg bg-gradient-to-r from-purple-600 to-violet-600 text-white text-sm font-semibold hover:from-purple-700 hover:to-violet-700 inline-flex items-center justify-center gap-2"
                  >
                    <CreditCard className="h-4 w-4" />
                    Upgrade to {p.name}
                  </button>
                ) : (
                  <div className="text-xs text-center text-slate-500">
                    Only Organization Owners can change plans
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {isOwner && (
        <div className="bg-white rounded-2xl border border-purple-100 shadow-sm overflow-x-auto">
          <div className="px-5 py-3.5 border-b border-purple-100 font-semibold text-sm text-slate-800">
            Invoice History (Stripe Test Mode)
          </div>
          <table className="w-full text-left border-collapse">
            <thead className="bg-purple-50/50 border-b border-purple-100 text-xs uppercase text-purple-800/70">
              <tr>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Plan</th>
                <th className="py-3 px-4">Amount</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {invoicesData?.items.map((inv) => (
                <tr key={inv.id}>
                  <td className="py-3 px-4 text-slate-600">
                    {new Date(inv.createdAt).toLocaleDateString()}
                  </td>
                  <td className="py-3 px-4 font-medium text-slate-900">{inv.planCode}</td>
                  <td className="py-3 px-4 text-slate-700">₹{(inv.amountPaid / 100).toFixed(2)}</td>
                  <td className="py-3 px-4">
                    <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700">
                      {inv.status}
                    </span>
                  </td>
                </tr>
              ))}
              {(!invoicesData || invoicesData.items.length === 0) && (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-slate-500">
                    No invoices generated yet.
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
