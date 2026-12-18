import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, clearStoredTokens, getStoredTokens, setStoredTokens } from '../lib/api';
import { OrganizationInfo, PlanInfo, SubscriptionStatus, UserInfo } from '../types';

interface AuthState {
  user: UserInfo | null;
  organization: OrganizationInfo | null;
  plan: PlanInfo | null;
  subscriptionStatus: SubscriptionStatus | null;
  loading: boolean;
}

interface AuthContextValue extends AuthState {
  refreshMe: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: {
    name: string;
    email: string;
    password: string;
    organizationName: string;
  }) => Promise<void>;
  acceptInvite: (payload: { token: string; name: string; password: string }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    organization: null,
    plan: null,
    subscriptionStatus: null,
    loading: true,
  });

  const refreshMe = useCallback(async () => {
    const { accessToken } = getStoredTokens();
    if (!accessToken) {
      setState({
        user: null,
        organization: null,
        plan: null,
        subscriptionStatus: null,
        loading: false,
      });
      return;
    }

    try {
      const data = await apiFetch<{
        user: UserInfo;
        organization: OrganizationInfo;
        plan: PlanInfo;
        subscriptionStatus: SubscriptionStatus;
      }>('/auth/me');
      setState({
        user: data.user,
        organization: data.organization,
        plan: data.plan,
        subscriptionStatus: data.subscriptionStatus,
        loading: false,
      });
    } catch {
      clearStoredTokens();
      setState({
        user: null,
        organization: null,
        plan: null,
        subscriptionStatus: null,
        loading: false,
      });
    }
  }, []);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const login = async (email: string, password: string) => {
    const data = await apiFetch<{ accessToken: string; refreshToken: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setStoredTokens(data.accessToken, data.refreshToken);
    await refreshMe();
  };

  const register = async (payload: {
    name: string;
    email: string;
    password: string;
    organizationName: string;
  }) => {
    const data = await apiFetch<{ accessToken: string; refreshToken: string }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setStoredTokens(data.accessToken, data.refreshToken);
    await refreshMe();
  };

  const acceptInvite = async (payload: { token: string; name: string; password: string }) => {
    const data = await apiFetch<{ accessToken: string; refreshToken: string }>(
      '/auth/accept-invite',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    setStoredTokens(data.accessToken, data.refreshToken);
    await refreshMe();
  };

  const logout = async () => {
    const { refreshToken } = getStoredTokens();
    if (refreshToken) {
      await apiFetch('/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken }),
      }).catch(() => undefined);
    }
    clearStoredTokens();
    setState({
      user: null,
      organization: null,
      plan: null,
      subscriptionStatus: null,
      loading: false,
    });
  };

  return (
    <AuthContext.Provider value={{ ...state, refreshMe, login, register, acceptInvite, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
