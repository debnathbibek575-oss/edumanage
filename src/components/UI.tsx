import React, { useEffect } from 'react';
import { Loader2, Moon, Sun, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';

export const ThemeToggle: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { theme, toggleTheme } = useTheme();
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
      className={`inline-flex items-center justify-center gap-2 px-3 py-2 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 active:scale-[0.98] transition-all cursor-pointer text-sm font-medium shadow-sm shrink-0 ${className}`}
    >
      {theme === 'light' ? <Moon className="w-4 h-4 text-indigo-600" /> : <Sun className="w-4 h-4 text-amber-400" />}
      <span className="hidden sm:inline">{theme === 'light' ? 'Dark' : 'Light'}</span>
    </button>
  );
};

export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <div
    className={`min-w-0 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm hover:shadow-md transition-shadow duration-200 ${className}`}
  >
    {children}
  </div>
);

export const StatCard: React.FC<{
  title: string;
  value: string | number;
  subtitle?: string;
  icon: React.ReactNode;
  gradient: string;
}> = ({ title, value, subtitle, icon, gradient }) => (
  <Card className="p-4 sm:p-5 relative overflow-hidden group">
    <div
      className={`absolute top-0 right-0 w-24 h-24 rounded-full blur-2xl opacity-15 group-hover:opacity-25 transition-opacity bg-gradient-to-br ${gradient}`}
    />
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
          {title}
        </p>
        <p className="mt-1.5 sm:mt-2 text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-white tracking-tight break-words">
          {value}
        </p>
        {subtitle && (
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">{subtitle}</p>
        )}
      </div>
      <div className={`p-2.5 sm:p-3 rounded-xl bg-gradient-to-br ${gradient} text-white shadow-md shrink-0`}>
        {icon}
      </div>
    </div>
  </Card>
);

export const Badge: React.FC<{
  children: React.ReactNode;
  variant?: 'blue' | 'purple' | 'green' | 'amber' | 'red' | 'slate';
  className?: string;
}> = ({ children, variant = 'blue', className = '' }) => {
  const styles: Record<string, string> = {
    blue: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
    purple: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800',
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    amber: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    red: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
    slate: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border max-w-full ${styles[variant]} ${className}`}
    >
      {children}
    </span>
  );
};

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, maxWidth = 'max-w-xl', children }) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-2 sm:p-4 bg-slate-950/60 backdrop-blur-sm animate-fade-in-up"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${maxWidth} max-h-[92dvh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden`}
      >
        <div className="flex items-start justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-display font-bold text-slate-900 dark:text-white break-words">
              {title}
            </h3>
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-4 sm:p-6 overflow-y-auto overscroll-contain">{children}</div>
      </div>
    </div>
  );
};

export const LoadingState: React.FC<{ message?: string }> = ({ message = 'Loading live data...' }) => (
  <div className="flex flex-col items-center justify-center py-16 px-4 text-center text-slate-500 dark:text-slate-400">
    <Loader2 className="w-8 h-8 animate-spin text-indigo-600 dark:text-indigo-400 mb-3" />
    <p className="text-sm font-medium">{message}</p>
  </div>
);

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center text-center py-12 px-4 sm:px-6 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
    <div className="p-3.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 mb-3">
      {icon}
    </div>
    <h4 className="text-base font-display font-bold text-slate-900 dark:text-white">{title}</h4>
    <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mt-1">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const AlertBanner: React.FC<{
  type: 'error' | 'success';
  message: string;
  onDismiss?: () => void;
}> = ({ type, message, onDismiss }) => (
  <div
    className={`flex items-start sm:items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs sm:text-sm font-medium ${
      type === 'error'
        ? 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/60 dark:border-rose-800 dark:text-rose-200'
        : 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-200'
    }`}
  >
    <div className="flex items-start sm:items-center gap-2.5 min-w-0">
      {type === 'error' ? <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />}
      <span className="break-words">{message}</span>
    </div>
    {onDismiss && (
      <button type="button" onClick={onDismiss} aria-label="Dismiss alert" className="opacity-70 hover:opacity-100 cursor-pointer shrink-0 p-1">
        <X className="w-4 h-4" />
      </button>
    )}
  </div>
);

export const inputClass =
  'w-full min-w-0 px-3.5 py-2.5 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/90 text-slate-900 dark:text-slate-100 placeholder-slate-400 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-all';

export const labelClass = 'block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5';

export const btnPrimary =
  'inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 hover:from-blue-700 hover:via-indigo-700 hover:to-purple-700 active:scale-[0.98] text-white font-semibold text-sm shadow-md shadow-indigo-500/20 hover:shadow-lg transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap';

export const btnSecondary =
  'inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 active:scale-[0.98] text-slate-700 dark:text-slate-200 font-semibold text-sm transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap';
