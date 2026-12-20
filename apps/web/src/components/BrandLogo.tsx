import { useId } from 'react';

export function BrandLogo({
  variant = 'light',
  subtitle = 'Multi-Tenant Workspace',
}: {
  variant?: 'light' | 'dark';
  subtitle?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const bgId = `zt-bg-${uid}`;
  const shineId = `zt-shine-${uid}`;

  const titleColor = variant === 'dark' ? 'text-white' : 'text-slate-900';
  const subColor = variant === 'dark' ? 'text-fuchsia-200/80' : 'text-purple-700/75';

  return (
    <div className="flex items-center gap-3">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 64 64"
        fill="none"
        className="h-9 w-9 shrink-0 drop-shadow-md"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={bgId} x1="4" y1="4" x2="60" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#9333EA" />
            <stop offset="55%" stopColor="#7C3AED" />
            <stop offset="100%" stopColor="#C026D3" />
          </linearGradient>
          <linearGradient id={shineId} x1="16" y1="14" x2="48" y2="50" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#F3E8FF" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="16" fill={`url(#${bgId})`} />
        <path
          d="M18 18H46L41 26H29.5L46 46H18L23 38H34.5L18 18Z"
          fill={`url(#${shineId})`}
        />
        <circle cx="47" cy="18" r="3.5" fill="#F0ABFC" />
      </svg>
      <div>
        <div className={`font-bold tracking-tight leading-tight text-lg ${titleColor}`}>Zentra</div>
        {subtitle && <div className={`text-xs ${subColor}`}>{subtitle}</div>}
      </div>
    </div>
  );
}
