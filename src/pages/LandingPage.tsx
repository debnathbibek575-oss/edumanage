import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  GraduationCap,
  ShieldCheck,
  Wallet,
  ArrowRight,
  Users,
  CalendarCheck,
  Award,
  BarChart3,
  FileText,
  MessageSquareMore,
  BellRing,
  Sparkles,
  CheckCircle2,
  BookOpenCheck,
  Lock,
} from 'lucide-react';
import { BrandLogo, HeroIllustration } from '../components/Logo';
import { ThemeToggle, btnPrimary, btnSecondary } from '../components/UI';
import { useAuth } from '../contexts/AuthContext';

export const LandingPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const handleFeesAction = (target: 'teacher' | 'student') => {
    if (user?.role === 'teacher') {
      navigate('/teacher/fees');
    } else if (user?.role === 'student') {
      navigate('/student?tab=fees');
    } else if (target === 'teacher') {
      navigate('/login/teacher?redirect=/teacher/fees');
    } else {
      navigate('/login/student?redirect=/student?tab=fees');
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-x-hidden">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-white/80 dark:bg-slate-950/80 border-b border-slate-200/70 dark:border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link to="/" className="shrink-0">
            <BrandLogo subtitle="Smart Coaching Management" />
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm font-semibold text-slate-600 dark:text-slate-300">
            <a href="#portals" className="hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors">
              Portals
            </a>
            <a href="#fees-section" className="hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors">
              Fees & WhatsApp
            </a>
            <a href="#features" className="hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors">
              Features
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <ThemeToggle />
            {user ? (
              <Link
                to={user.role === 'teacher' ? '/teacher' : '/student'}
                className={btnPrimary}
              >
                Go to Dashboard <ArrowRight className="w-4 h-4" />
              </Link>
            ) : (
              <>
                <Link to="/login/student" className={`${btnSecondary} hidden sm:inline-flex`}>
                  Student Login
                </Link>
                <Link to="/login/teacher" className={btnPrimary}>
                  Teacher Login
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative pt-12 pb-20 lg:pt-20 lg:pb-24 overflow-hidden">
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute -top-32 -left-32 w-[500px] h-[500px] rounded-full bg-blue-500/15 dark:bg-blue-600/15 blur-3xl" />
          <div className="absolute top-10 right-0 w-[480px] h-[480px] rounded-full bg-purple-500/15 dark:bg-purple-600/15 blur-3xl" />
        </div>

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-2 gap-12 items-center">
          <div className="space-y-6 animate-fade-in-up">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-200/80 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-xs font-bold tracking-wide">
              <Sparkles className="w-3.5 h-3.5" />
              ALL-IN-ONE COACHING INSTITUTE OPERATING SYSTEM
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-display font-extrabold tracking-tight leading-[1.1]">
              Smart Coaching &{' '}
              <span className="bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 dark:from-blue-400 dark:via-indigo-400 dark:to-purple-400 bg-clip-text text-transparent">
                Institute Management
              </span>
            </h1>

            <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
              Built for educators managing multiple batches and hundreds of students. Control attendance, tests,
              tie-safe batch rankings, daily feedback, class routines, notices, PDF report cards, fees, and automated
              WhatsApp guardian reminders from a single colorful dashboard.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link to="/login/teacher" className={`${btnPrimary} px-6 py-3 text-base`}>
                <ShieldCheck className="w-5 h-5" /> Teacher Portal
              </Link>
              <Link to="/login/student" className={`${btnSecondary} px-6 py-3 text-base`}>
                <GraduationCap className="w-5 h-5 text-purple-600 dark:text-purple-400" /> Student Portal
              </Link>
              <a
                href="#fees-section"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl font-semibold text-sm text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-all"
              >
                <Wallet className="w-4 h-4" /> Fees Management
              </a>
            </div>

            <div className="grid grid-cols-3 gap-4 pt-4 border-t border-slate-200/80 dark:border-slate-800 max-w-lg">
              <div>
                <div className="text-xl font-display font-extrabold text-blue-600 dark:text-blue-400">Multi-Batch</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Unlimited batches & routines</div>
              </div>
              <div>
                <div className="text-xl font-display font-extrabold text-purple-600 dark:text-purple-400">PDF & Excel</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">1-click report cards & exports</div>
              </div>
              <div>
                <div className="text-xl font-display font-extrabold text-emerald-600 dark:text-emerald-400">WhatsApp API</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Auto &gt;2m overdue alerts</div>
              </div>
            </div>
          </div>

          <div>
            <HeroIllustration />
          </div>
        </div>
      </section>

      {/* Three Main Sections / Portal Cards */}
      <section id="portals" className="py-16 bg-white/70 dark:bg-slate-900/40 border-y border-slate-200/70 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <h2 className="text-3xl sm:text-4xl font-display font-extrabold tracking-tight">
              Three Dedicated Portals, One Unified Platform
            </h2>
            <p className="mt-3 text-slate-600 dark:text-slate-400">
              Choose your portal to manage coaching operations, track personal academic growth, or handle fee collections.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-7">
            {/* 1. Teacher Login Card */}
            <div className="group relative rounded-3xl p-7 bg-white dark:bg-slate-900 border border-blue-200/80 dark:border-blue-900/60 shadow-lg shadow-blue-500/5 hover:shadow-xl hover:-translate-y-1 transition-all duration-300 flex flex-col">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-lg shadow-blue-500/25 mb-5">
                <ShieldCheck className="w-7 h-7" />
              </div>
              <h3 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                1. Teacher Login
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed flex-1">
                Sign in with Teacher Name, Unique Teacher ID, and Password for complete administrative control over your
                batches, students, attendance, exams, rankings, routines, notices, analytics, and backups.
              </p>
              <ul className="mt-4 space-y-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-blue-500" /> Strict multi-teacher data isolation</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-blue-500" /> Auto rankings & PDF/Excel exports</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-blue-500" /> SQLite backup & JSON recovery</li>
              </ul>
              <Link
                to="/login/teacher"
                className="mt-6 w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-semibold text-sm shadow-md transition-all"
              >
                Enter Teacher Dashboard <ArrowRight className="w-4 h-4" />
              </Link>
            </div>

            {/* 2. Student Login Card */}
            <div className="group relative rounded-3xl p-7 bg-white dark:bg-slate-900 border border-purple-200/80 dark:border-purple-900/60 shadow-lg shadow-purple-500/5 hover:shadow-xl hover:-translate-y-1 transition-all duration-300 flex flex-col">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-indigo-600 to-purple-600 text-white flex items-center justify-center shadow-lg shadow-purple-500/25 mb-5">
                <GraduationCap className="w-7 h-7" />
              </div>
              <h3 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                2. Student Login
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed flex-1">
                Sign in with Student Name, Student ID, and Password to access your personalized academic portal:
                attendance %, test marks, batch rank, teacher feedback, timetable, notices, and PDF report card.
              </p>
              <ul className="mt-4 space-y-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-purple-500" /> Personal records & batch timetable</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-purple-500" /> Download official PDF report card</li>
                <li className="flex items-center gap-2"><Lock className="w-4 h-4 text-purple-500" /> Protected read-only student access</li>
              </ul>
              <Link
                to="/login/student"
                className="mt-6 w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-semibold text-sm shadow-md transition-all"
              >
                Enter Student Portal <ArrowRight className="w-4 h-4" />
              </Link>
            </div>

            {/* 3. Fees Management Card */}
            <div
              id="fees-section"
              className="group relative rounded-3xl p-7 bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-900/60 shadow-lg shadow-emerald-500/5 hover:shadow-xl hover:-translate-y-1 transition-all duration-300 flex flex-col"
            >
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-lg shadow-emerald-500/25 mb-5">
                <Wallet className="w-7 h-7" />
              </div>
              <h3 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                3. Fees Management
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed flex-1">
                Complete monthly & course fee ledger with partial payments, receipt numbers, overdue alerts, and
                automatic WhatsApp Business Platform API guardian reminders after 2+ consecutive unpaid months.
              </p>
              <ul className="mt-4 space-y-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-500" /> Paid, Pending & Overdue status tracking</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-500" /> Guardian consent & duplicate prevention</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-500" /> Monthly collection reports & receipts</li>
              </ul>
              <div className="mt-6 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleFeesAction('teacher')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-semibold text-xs sm:text-sm shadow-md transition-all cursor-pointer"
                >
                  Teacher Fees
                </button>
                <button
                  type="button"
                  onClick={() => handleFeesAction('student')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 font-semibold text-xs sm:text-sm transition-all cursor-pointer"
                >
                  My Fee Status
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Feature Grid */}
      <section id="features" className="py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <h2 className="text-3xl font-display font-extrabold tracking-tight">
              Everything Required to Run a Modern Coaching Institute
            </h2>
            <p className="mt-3 text-slate-600 dark:text-slate-400">
              Designed for non-technical teachers to operate effortlessly on desktop, tablet, and mobile.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {
                icon: <Users className="w-5 h-5" />,
                color: 'from-blue-500 to-cyan-500',
                title: 'Batches & Profiles',
                desc: 'Create unlimited batches with unique IDs, assign subjects & schedules, and search students instantly.',
              },
              {
                icon: <CalendarCheck className="w-5 h-5" />,
                color: 'from-indigo-500 to-blue-600',
                title: 'Attendance Tracker',
                desc: 'Daily & monthly attendance views, automatic percentages, and easy correction of past entries.',
              },
              {
                icon: <BookOpenCheck className="w-5 h-5" />,
                color: 'from-violet-500 to-purple-600',
                title: 'Exams & Daily Progress',
                desc: 'Record test scores, homework completion, classroom participation, and personal mentor feedback.',
              },
              {
                icon: <Award className="w-5 h-5" />,
                color: 'from-amber-500 to-orange-600',
                title: 'Fair Tie-Safe Rankings',
                desc: 'Auto-calculated batch leaderboards & exam rank snapshots with standard competition tie handling.',
              },
              {
                icon: <BellRing className="w-5 h-5" />,
                color: 'from-rose-500 to-pink-600',
                title: 'Routines & Notice Board',
                desc: 'Weekly batch timetables plus urgent exam, holiday, cancellation, and fee announcements.',
              },
              {
                icon: <MessageSquareMore className="w-5 h-5" />,
                color: 'from-emerald-500 to-green-600',
                title: 'WhatsApp Auto-Alerts',
                desc: 'Official WhatsApp Cloud API alerts to guardians when dues stay unpaid >2 consecutive months.',
              },
              {
                icon: <FileText className="w-5 h-5" />,
                color: 'from-fuchsia-500 to-purple-600',
                title: 'PDF Report Cards',
                desc: 'Downloadable academic report cards with marks, attendance, rank, feedback & summary.',
              },
              {
                icon: <BarChart3 className="w-5 h-5" />,
                color: 'from-sky-500 to-indigo-600',
                title: 'Charts, Excel & Backups',
                desc: 'Interactive Recharts analytics, PDF/Excel exports, and SQLite/JSON backup & recovery.',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm hover:shadow-md transition-all"
              >
                <div
                  className={`w-10 h-10 rounded-xl bg-gradient-to-br ${item.color} text-white flex items-center justify-center mb-3.5 shadow-sm`}
                >
                  {item.icon}
                </div>
                <h3 className="font-display font-bold text-slate-900 dark:text-white text-base">{item.title}</h3>
                <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="mt-auto border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <BrandLogo size="sm" subtitle="Smart Coaching & Institute Management System" />
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Secure Role-Based Platform • Teacher & Student Portals • Automated WhatsApp & PDF Reporting
          </p>
        </div>
      </footer>
    </div>
  );
};
