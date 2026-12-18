import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import {
  Building2,
  CheckSquare,
  CreditCard,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  Users,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Role } from '../types';
import { BrandLogo } from './BrandLogo';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: Role[];
}

const NAV_ITEMS: NavItem[] = [
  {
    to: '/',
    label: 'Dashboard',
    icon: LayoutDashboard,
    roles: ['OWNER', 'ADMIN', 'MANAGER', 'MEMBER'],
  },
  {
    to: '/projects',
    label: 'Projects',
    icon: FolderKanban,
    roles: ['OWNER', 'ADMIN', 'MANAGER', 'MEMBER'],
  },
  {
    to: '/tasks',
    label: 'Tasks',
    icon: CheckSquare,
    roles: ['OWNER', 'ADMIN', 'MANAGER', 'MEMBER'],
  },
  {
    to: '/customers',
    label: 'Customers',
    icon: UserCheck,
    roles: ['OWNER', 'ADMIN', 'MANAGER'],
  },
  {
    to: '/team',
    label: 'Team & Settings',
    icon: Users,
    roles: ['OWNER', 'ADMIN', 'MANAGER', 'MEMBER'],
  },
  {
    to: '/billing',
    label: 'Billing & Plan',
    icon: CreditCard,
    roles: ['OWNER', 'ADMIN'],
  },
  {
    to: '/audit-logs',
    label: 'Audit Logs',
    icon: ScrollText,
    roles: ['OWNER', 'ADMIN'],
  },
];

export function Layout() {
  const { user, organization, plan, subscriptionStatus, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  if (!user) return null;

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  const sidebarContent = (
    <>
      <div className="px-5 py-5 border-b border-purple-900/50 flex items-center justify-between">
        <Link to="/" onClick={() => setMobileOpen(false)}>
          <BrandLogo variant="dark" />
        </Link>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-purple-300 hover:bg-purple-900/40"
          aria-label="Close menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="px-5 py-4 border-b border-purple-900/50">
        <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-purple-300/70 mb-1">
          <Building2 className="h-3.5 w-3.5" />
          Workspace
        </div>
        <div className="font-medium text-sm text-white truncate">{organization?.name}</div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-purple-500/20 text-purple-200 border border-purple-400/30">
            {plan?.name || 'Free'} Plan
          </span>
          {subscriptionStatus === 'PAST_DUE' && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-amber-500/20 text-amber-200 border border-amber-400/30">
              Past Due
            </span>
          )}
          {subscriptionStatus === 'CANCELLED' && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-rose-500/20 text-rose-200">
              Cancelling
            </span>
          )}
        </div>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                  isActive
                    ? 'bg-gradient-to-r from-purple-600 to-violet-600 text-white shadow-md shadow-purple-950/50'
                    : 'text-purple-100/75 hover:bg-purple-900/40 hover:text-white'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              {item.label}
            </NavLink>
          );
        })}
      </nav>

      <div className="p-4 border-t border-purple-900/50">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-sm font-medium text-white truncate">{user.name}</div>
            <div className="text-xs text-purple-300/80 truncate">
              {user.role} • {user.email}
            </div>
          </div>
          <button
            onClick={() => void logout()}
            title="Log out"
            className="p-2 rounded-lg text-purple-300 hover:text-white hover:bg-purple-900/40 transition"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#FAF8FF]">
      {/* Mobile Header */}
      <header className="lg:hidden bg-[#170E2E] text-white px-4 py-3 flex items-center justify-between border-b border-purple-900/50">
        <BrandLogo variant="dark" subtitle="" />
        <button
          onClick={() => setMobileOpen(true)}
          className="p-2 rounded-lg text-purple-200 hover:bg-purple-900/40"
          aria-label="Open menu"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-50 w-64 bg-[#170E2E] text-slate-100 flex flex-col">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 bg-[#170E2E] text-slate-100 flex-col shrink-0 border-r border-purple-950">
        {sidebarContent}
      </aside>

      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
