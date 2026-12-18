import { Link, NavLink, Outlet } from 'react-router-dom';
import {
  Building2,
  CheckSquare,
  CreditCard,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  ScrollText,
  Users,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Role } from '../types';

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
    label: 'Team & Roles',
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

  if (!user) return null;

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  return (
    <div className="min-h-screen flex bg-slate-50">
      <aside className="w-64 bg-slate-900 text-slate-100 flex flex-col shrink-0">
        <div className="px-5 py-5 border-b border-slate-800">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-indigo-600 flex items-center justify-center font-bold text-white">
              FS
            </div>
            <div>
              <div className="font-semibold tracking-tight text-white">FlowSuite</div>
              <div className="text-xs text-slate-400">Multi-Tenant SaaS</div>
            </div>
          </Link>
        </div>

        <div className="px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400 mb-1">
            <Building2 className="h-3.5 w-3.5" />
            Workspace
          </div>
          <div className="font-medium text-sm text-white truncate">{organization?.name}</div>
          <div className="mt-2 flex items-center gap-2">
            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
              {plan?.name || 'Free'} Plan
            </span>
            {subscriptionStatus === 'PAST_DUE' && (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-amber-500/20 text-amber-300">
                Past Due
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
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                    isActive
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-sm font-medium text-white truncate">{user.name}</div>
              <div className="text-xs text-slate-400 truncate">
                {user.role} • {user.email}
              </div>
            </div>
            <button
              onClick={() => void logout()}
              title="Log out"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-6xl mx-auto px-6 py-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
