import React from 'react';

export const BrandLogo: React.FC<{ size?: 'sm' | 'md' | 'lg'; subtitle?: string; hideSubtitleOnMobile?: boolean }> = ({
  size = 'md',
  subtitle,
  hideSubtitleOnMobile = false,
}) => {
  const iconSize = size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-12 w-12' : 'h-10 w-10';
  const textSize = size === 'sm' ? 'text-base sm:text-lg' : size === 'lg' ? 'text-2xl' : 'text-lg sm:text-xl';

  return (
    <div className="inline-flex items-center gap-2.5 sm:gap-3 select-none min-w-0 max-w-full">
      <div
        className={`${iconSize} rounded-xl bg-gradient-to-br from-blue-600 via-indigo-600 to-purple-600 p-2 shadow-lg shadow-indigo-500/25 flex items-center justify-center shrink-0`}
      >
        <svg viewBox="0 0 36 36" fill="none" className="w-full h-full">
          <path
            d="M18 5L4 12L18 19L32 12L18 5Z"
            fill="white"
            fillOpacity="0.95"
          />
          <path
            d="M9 16.5V25C9 27.8 13.03 30 18 30C22.97 30 27 27.8 27 25V16.5L18 21L9 16.5Z"
            fill="#DBEAFE"
            fillOpacity="0.9"
          />
          <circle cx="30" cy="23" r="2.2" fill="#FDE047" />
          <path d="M30 13.5V21" stroke="#FDE047" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </div>
      <div className="leading-tight min-w-0">
        <div className={`font-display font-extrabold tracking-tight truncate ${textSize} bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 dark:from-blue-400 dark:via-indigo-400 dark:to-purple-400 bg-clip-text text-transparent`}>
          EduManage
        </div>
        {subtitle && (
          <div
            className={`text-[11px] font-medium text-slate-500 dark:text-slate-400 tracking-wide truncate ${
              hideSubtitleOnMobile ? 'hidden sm:block' : ''
            }`}
          >
            {subtitle}
          </div>
        )}
      </div>
    </div>
  );
};

export const HeroIllustration: React.FC = () => (
  <div className="relative w-full max-w-lg mx-auto animate-float">
    <div className="absolute -inset-4 rounded-3xl bg-gradient-to-r from-blue-500/25 via-indigo-500/25 to-purple-500/25 blur-2xl" />
    <svg
      viewBox="0 0 520 400"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="relative w-full h-auto drop-shadow-2xl"
    >
      {/* Main Dashboard Card */}
      <rect x="28" y="30" width="464" height="336" rx="26" className="fill-white dark:fill-slate-900" />
      <rect
        x="28"
        y="30"
        width="464"
        height="336"
        rx="26"
        stroke="url(#heroBorder)"
        strokeWidth="2"
      />
      {/* Top Gradient Header */}
      <path d="M28 56C28 41.6406 39.6406 30 54 30H466C480.359 30 492 41.6406 492 56V96H28V56Z" fill="url(#heroGrad)" />
      <circle cx="58" cy="63" r="7" fill="white" fillOpacity="0.35" />
      <circle cx="80" cy="63" r="7" fill="white" fillOpacity="0.35" />
      <circle cx="102" cy="63" r="7" fill="white" fillOpacity="0.35" />
      <rect x="134" y="55" width="160" height="16" rx="8" fill="white" fillOpacity="0.28" />
      <rect x="394" y="51" width="76" height="24" rx="12" fill="white" fillOpacity="0.9" />
      <rect x="410" y="59" width="44" height="8" rx="4" fill="#4F46E5" />

      {/* Metric Cards Row */}
      <rect x="52" y="116" width="130" height="72" rx="14" className="fill-blue-50 dark:fill-slate-800" />
      <circle cx="76" cy="140" r="12" fill="#3B82F6" />
      <rect x="96" y="132" width="66" height="8" rx="4" className="fill-slate-300 dark:fill-slate-600" />
      <rect x="64" y="162" width="74" height="12" rx="6" fill="#2563EB" />

      <rect x="195" y="116" width="130" height="72" rx="14" className="fill-purple-50 dark:fill-slate-800" />
      <circle cx="219" cy="140" r="12" fill="#9333EA" />
      <rect x="239" y="132" width="66" height="8" rx="4" className="fill-slate-300 dark:fill-slate-600" />
      <rect x="207" y="162" width="74" height="12" rx="6" fill="#7C3AED" />

      <rect x="338" y="116" width="130" height="72" rx="14" className="fill-emerald-50 dark:fill-slate-800" />
      <circle cx="362" cy="140" r="12" fill="#10B981" />
      <rect x="382" y="132" width="66" height="8" rx="4" className="fill-slate-300 dark:fill-slate-600" />
      <rect x="350" y="162" width="74" height="12" rx="6" fill="#059669" />

      {/* Chart Area */}
      <rect x="52" y="206" width="268" height="136" rx="16" className="fill-slate-50 dark:fill-slate-800/80" />
      <rect x="70" y="224" width="108" height="10" rx="5" className="fill-slate-300 dark:fill-slate-600" />
      <rect x="72" y="294" width="22" height="32" rx="6" fill="#93C5FD" />
      <rect x="108" y="276" width="22" height="50" rx="6" fill="#60A5FA" />
      <rect x="144" y="260" width="22" height="66" rx="6" fill="#6366F1" />
      <rect x="180" y="246" width="22" height="80" rx="6" fill="#7C3AED" />
      <rect x="216" y="268" width="22" height="58" rx="6" fill="#8B5CF6" />
      <rect x="252" y="236" width="22" height="90" rx="6" fill="url(#heroGrad)" />

      {/* Leaderboard / WhatsApp Card */}
      <rect x="334" y="206" width="134" height="136" rx="16" className="fill-indigo-50 dark:fill-slate-800" />
      <rect x="350" y="222" width="82" height="10" rx="5" fill="#4F46E5" />
      <circle cx="362" cy="256" r="10" fill="#F59E0B" />
      <rect x="380" y="250" width="70" height="8" rx="4" className="fill-slate-400 dark:fill-slate-500" />
      <circle cx="362" cy="286" r="10" fill="#10B981" />
      <rect x="380" y="280" width="70" height="8" rx="4" className="fill-slate-400 dark:fill-slate-500" />
      <circle cx="362" cy="316" r="10" fill="#8B5CF6" />
      <rect x="380" y="310" width="70" height="8" rx="4" className="fill-slate-400 dark:fill-slate-500" />

      {/* Floating Badge */}
      <rect x="344" y="14" width="134" height="34" rx="17" fill="#10B981" />
      <circle cx="363" cy="31" r="6" fill="white" />
      <rect x="377" y="27" width="84" height="8" rx="4" fill="white" />

      <defs>
        <linearGradient id="heroGrad" x1="28" y1="30" x2="492" y2="366" gradientUnits="userSpaceOnUse">
          <stop stopColor="#2563EB" />
          <stop offset="0.5" stopColor="#4F46E5" />
          <stop offset="1" stopColor="#7C3AED" />
        </linearGradient>
        <linearGradient id="heroBorder" x1="28" y1="30" x2="492" y2="366" gradientUnits="userSpaceOnUse">
          <stop stopColor="#93C5FD" stopOpacity="0.6" />
          <stop offset="1" stopColor="#C4B5FD" stopOpacity="0.6" />
        </linearGradient>
      </defs>
    </svg>
  </div>
);
