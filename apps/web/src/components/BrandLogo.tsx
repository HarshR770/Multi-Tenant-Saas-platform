export function BrandLogo({
  variant = 'light',
  subtitle = 'Multi-Tenant Workspace',
}: {
  variant?: 'light' | 'dark';
  subtitle?: string;
}) {
  const titleColor = variant === 'dark' ? 'text-white' : 'text-slate-900';
  const subColor = variant === 'dark' ? 'text-purple-300/80' : 'text-slate-500';

  return (
    <div className="flex items-center gap-3">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 64 64"
        fill="none"
        className="h-9 w-9 shrink-0 drop-shadow-sm"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="pf-logo-grad" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#9333EA" />
            <stop offset="100%" stopColor="#6D28D9" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="16" fill="url(#pf-logo-grad)" />
        <path d="M32 13L49 23L32 33L15 23L32 13Z" fill="#FFFFFF" />
        <path
          d="M15 31L32 41L49 31"
          stroke="#E9D5FF"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M15 41L32 51L49 41"
          stroke="#C4B5FD"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div>
        <div className={`font-bold tracking-tight leading-tight ${titleColor}`}>PrismFlow</div>
        {subtitle && <div className={`text-xs ${subColor}`}>{subtitle}</div>}
      </div>
    </div>
  );
}
