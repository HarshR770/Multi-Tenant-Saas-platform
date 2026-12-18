import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CreditCard, ShieldCheck, XCircle } from 'lucide-react';
import { apiFetch, ApiClientError } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export function MockCheckoutPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { refreshMe } = useAuth();
  const planCode = searchParams.get('plan') || 'STARTER';
  const sessionId = searchParams.get('sessionId') || `cs_sandbox_${Date.now()}`;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amount = planCode === 'PROFESSIONAL' ? '₹999' : '₹499';

  const triggerOutcome = async (outcome: 'success' | 'payment_failed') => {
    setLoading(true);
    setError(null);
    try {
      await apiFetch('/billing/mock-complete', {
        method: 'POST',
        body: JSON.stringify({ planCode, sessionId, outcome }),
      });
      await refreshMe();
      navigate(
        outcome === 'success'
          ? `/billing?checkout=success&plan=${planCode}`
          : `/billing?checkout=failed`
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Checkout simulation failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto bg-white rounded-2xl border border-purple-100 shadow-sm p-8 space-y-6">
      <div className="flex items-center justify-between border-b border-purple-100 pb-4">
        <div>
          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-100 text-purple-800">
            STRIPE TEST MODE SANDBOX
          </span>
          <h1 className="text-xl font-bold text-slate-900 mt-2">
            PrismFlow {planCode === 'PROFESSIONAL' ? 'Professional' : 'Starter'} Plan
          </h1>
          <p className="text-sm text-slate-500">Monthly recurring subscription • {amount}/month</p>
        </div>
        <CreditCard className="h-8 w-8 text-purple-600" />
      </div>

      {error && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 text-sm">
          {error}
        </div>
      )}

      <div className="rounded-xl bg-purple-50/50 border border-purple-100 p-4 space-y-2 text-sm">
        <div className="flex justify-between">
          <span className="text-slate-500">Test Card</span>
          <span className="font-mono text-slate-900">4242 •••• •••• 4242</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-500">Session ID</span>
          <span className="font-mono text-xs text-slate-700">{sessionId}</span>
        </div>
      </div>

      <div className="space-y-3">
        <button
          onClick={() => void triggerOutcome('success')}
          disabled={loading}
          className="w-full py-2.5 px-4 rounded-lg bg-gradient-to-r from-purple-600 to-violet-600 text-white text-sm font-semibold hover:from-purple-700 hover:to-violet-700 disabled:opacity-60 inline-flex items-center justify-center gap-2"
        >
          <ShieldCheck className="h-4 w-4" />
          {loading ? 'Processing webhook...' : `Pay ${amount} (Simulate Successful Webhook)`}
        </button>

        <button
          onClick={() => void triggerOutcome('payment_failed')}
          disabled={loading}
          className="w-full py-2.5 px-4 rounded-lg border border-rose-300 text-rose-700 text-sm font-medium hover:bg-rose-50 disabled:opacity-60 inline-flex items-center justify-center gap-2"
        >
          <XCircle className="h-4 w-4" />
          Simulate Failed Payment (Past Due Grace Period)
        </button>

        <button
          onClick={() => navigate('/billing')}
          disabled={loading}
          className="w-full py-2 text-xs text-slate-500 hover:text-slate-800"
        >
          Cancel and return to billing
        </button>
      </div>
    </div>
  );
}
