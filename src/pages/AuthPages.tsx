import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, GraduationCap, ShieldCheck, Sparkles, UserPlus, LogIn } from 'lucide-react';
import { BrandLogo } from '../components/Logo';
import { AlertBanner, ThemeToggle, btnPrimary, btnSecondary, inputClass, labelClass } from '../components/UI';
import { apiFetch, setAuthToken } from '../lib/api';
import { useAuth, type AuthUser } from '../contexts/AuthContext';

export const TeacherAuthPage: React.FC = () => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [teacherName, setTeacherName] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [password, setPassword] = useState('');
  const [instituteName, setInstituteName] = useState('');
  const [subjects, setSubjects] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [demoMode, setDemoMode] = useState(false);

  useEffect(() => {
    apiFetch<{ demoMode: boolean }>('/api/auth/config')
      .then((res) => setDemoMode(Boolean(res.demoMode)))
      .catch(() => setDemoMode(false));
  }, []);

  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { setUser } = useAuth();
  const redirect = searchParams.get('redirect') || '/teacher';

  const fillDemo = () => {
    setMode('login');
    setTeacherName('Dr. Rajesh Sharma');
    setTeacherId('TCH-1001');
    setPassword('teacher123');
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/teacher/login' : '/api/auth/teacher/register';
      const body =
        mode === 'login'
          ? { teacherName, teacherId, password }
          : { teacherName, teacherId, password, instituteName, subjects, email, phone };

      const res = await apiFetch<{ token?: string; user: AuthUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (res.token) setAuthToken(res.token);
      setUser(res.user);
      navigate(redirect);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-50 dark:from-slate-950 dark:via-slate-900 dark:to-indigo-950/40">
      <header className="max-w-6xl w-full mx-auto px-4 py-4 sm:py-5 flex items-center justify-between gap-3">
        <Link to="/" className="inline-flex items-center gap-2 min-h-[40px] text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-indigo-600">
          <ArrowLeft className="w-4 h-4 shrink-0" /> Back to Home
        </Link>
        <ThemeToggle />
      </header>

      <main className="flex-1 flex items-center justify-center px-3 sm:px-4 py-6 sm:py-8">
        <div className="w-full max-w-md rounded-2xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-2xl p-5 sm:p-8 animate-fade-in-up">
          <div className="text-center mb-6">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-lg shadow-blue-500/25 mb-3">
              <ShieldCheck className="w-7 h-7" />
            </div>
            <h1 className="text-2xl font-display font-extrabold text-slate-900 dark:text-white">
              Teacher Portal
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Manage your batches, students, exams, rankings, and fees
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 mb-6">
            <button
              type="button"
              onClick={() => { setMode('login'); setError(''); }}
              className={`py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                mode === 'login'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <LogIn className="w-3.5 h-3.5" /> Teacher Login
            </button>
            <button
              type="button"
              onClick={() => { setMode('register'); setError(''); }}
              className={`py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                mode === 'register'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" /> New Teacher Account
            </button>
          </div>

          {error && (
            <div className="mb-4">
              <AlertBanner type="error" message={error} onDismiss={() => setError('')} />
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className={labelClass}>Teacher Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Dr. Rajesh Sharma"
                value={teacherName}
                onChange={(e) => setTeacherName(e.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Unique Teacher ID</label>
              <input
                type="text"
                required
                placeholder="e.g. TCH-1001"
                value={teacherId}
                onChange={(e) => setTeacherId(e.target.value)}
                className={inputClass}
              />
            </div>

            {mode === 'register' && (
              <>
                <div>
                  <label className={labelClass}>Coaching / Institute Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Apex Scholars Coaching"
                    value={instituteName}
                    onChange={(e) => setInstituteName(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={labelClass}>Subjects</label>
                    <input
                      type="text"
                      placeholder="Physics, Math"
                      value={subjects}
                      onChange={(e) => setSubjects(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Phone</label>
                    <input
                      type="text"
                      placeholder="+91..."
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                </div>
                <div>
                  <label className={labelClass}>Email (Optional)</label>
                  <input
                    type="email"
                    placeholder="teacher@institute.edu"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </>
            )}

            <div>
              <label className={labelClass}>Password</label>
              <input
                type="password"
                required
                placeholder="Enter password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClass}
              />
            </div>

            <button type="submit" disabled={submitting} className={`${btnPrimary} w-full py-3`}>
              {submitting ? 'Authenticating...' : mode === 'login' ? 'Sign In to Teacher Dashboard' : 'Create Teacher Account'}
            </button>
          </form>

          {mode === 'login' && demoMode && (
            <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 mb-2">
                <span className="inline-flex items-center gap-1 font-semibold">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-500" /> Demo Account Ready
                </span>
                <span>TCH-1001 • teacher123</span>
              </div>
              <button type="button" onClick={fillDemo} className={`${btnSecondary} w-full py-2 text-xs`}>
                Fill Demo Teacher Credentials
              </button>
            </div>
          )}

          <div className="mt-5 text-center text-xs text-slate-500 dark:text-slate-400">
            Are you a student?{' '}
            <Link to="/login/student" className="font-semibold text-purple-600 dark:text-purple-400 hover:underline">
              Switch to Student Login
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
};

export const StudentAuthPage: React.FC = () => {
  const [studentName, setStudentName] = useState('');
  const [studentId, setStudentId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [demoMode, setDemoMode] = useState(false);

  useEffect(() => {
    apiFetch<{ demoMode: boolean }>('/api/auth/config')
      .then((res) => setDemoMode(Boolean(res.demoMode)))
      .catch(() => setDemoMode(false));
  }, []);

  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { setUser } = useAuth();
  const redirect = searchParams.get('redirect') || '/student';

  const fillDemo = (name: string, id: string) => {
    setStudentName(name);
    setStudentId(id);
    setPassword('student123');
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ token?: string; user: AuthUser }>('/api/auth/student/login', {
        method: 'POST',
        body: JSON.stringify({ studentName, studentId, password }),
      });
      if (res.token) setAuthToken(res.token);
      setUser(res.user);
      navigate(redirect);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Student login failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-indigo-50 via-purple-50 to-pink-50 dark:from-slate-950 dark:via-slate-900 dark:to-purple-950/40">
      <header className="max-w-6xl w-full mx-auto px-4 py-4 sm:py-5 flex items-center justify-between gap-3">
        <Link to="/" className="inline-flex items-center gap-2 min-h-[40px] text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-purple-600 shrink-0">
          <ArrowLeft className="w-4 h-4 shrink-0" /> Back to Home
        </Link>
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <div className="hidden xs:block sm:block">
            <BrandLogo size="sm" />
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-3 sm:px-4 py-6 sm:py-8">
        <div className="w-full max-w-md rounded-2xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-2xl p-5 sm:p-8 animate-fade-in-up">
          <div className="text-center mb-6">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-indigo-600 to-purple-600 text-white shadow-lg shadow-purple-500/25 mb-3">
              <GraduationCap className="w-7 h-7" />
            </div>
            <h1 className="text-2xl font-display font-extrabold text-slate-900 dark:text-white">
              Student Login
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              View your attendance, test marks, batch rank, timetable, fees & PDF report card
            </p>
          </div>

          {error && (
            <div className="mb-4">
              <AlertBanner type="error" message={error} onDismiss={() => setError('')} />
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className={labelClass}>Student Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Aarav Patel"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Unique Student ID</label>
              <input
                type="text"
                required
                placeholder="e.g. STU-2026-001"
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Password</label>
              <input
                type="password"
                required
                placeholder="Enter password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClass}
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 min-h-[44px] rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-semibold text-sm shadow-md transition-all cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Signing In...' : 'Sign In to Student Dashboard'}
            </button>
          </form>

          {demoMode && (
            <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1 font-semibold">
                  <Sparkles className="w-3.5 h-3.5 text-purple-500" /> Demo Students
                </span>
                <span>Password: student123</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => fillDemo('Aarav Patel', 'STU-2026-001')}
                  className={`${btnSecondary} py-2 text-xs`}
                >
                  Aarav (Paid)
                </button>
                <button
                  type="button"
                  onClick={() => fillDemo('Rohan Kulkarni', 'STU-2026-003')}
                  className={`${btnSecondary} py-2 text-xs`}
                >
                  Rohan (Overdue)
                </button>
              </div>
            </div>
          )}

          <div className="mt-5 text-center text-xs text-slate-500 dark:text-slate-400">
            Are you a teacher?{' '}
            <Link to="/login/teacher" className="font-semibold text-blue-600 dark:text-blue-400 hover:underline">
              Switch to Teacher Login
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
};
