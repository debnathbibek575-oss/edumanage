import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  GraduationCap,
  CalendarCheck,
  FileSpreadsheet,
  TrendingUp,
  Trophy,
  CalendarDays,
  BellRing,
  Wallet,
  FileDown,
  LogOut,
  Home,
  Clock,
  MapPin,
  Lock,
  User,
  Menu,
  X,
} from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { apiFetch, downloadFile, formatCurrency } from '../../lib/api';
import { useAuth } from '../../contexts/AuthContext';
import { BrandLogo } from '../../components/Logo';
import {
  AlertBanner,
  Badge,
  Card,
  LoadingState,
  StatCard,
  ThemeToggle,
  btnPrimary,
} from '../../components/UI';

type StudentTab = 'overview' | 'attendance' | 'exams' | 'feedback' | 'routine' | 'fees' | 'report';

export const StudentDashboard: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as StudentTab) || 'overview';
  const [activeTab, setActiveTab] = useState<StudentTab>(initialTab);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [data, setData] = useState<any>(null);
  const [reportCard, setReportCard] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const { logout } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    Promise.all([apiFetch('/api/student/dashboard'), apiFetch<{ reportCard: any }>('/api/student/report-card')])
      .then(([dash, rc]) => {
        setData(dash);
        setReportCard(rc.reportCard);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load student dashboard'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);

  const switchTab = (t: StudentTab) => {
    setActiveTab(t);
    setSearchParams({ tab: t });
    setMobileMenuOpen(false);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  if (loading) return <LoadingState message="Loading your personalized student portal..." />;
  if (error) return <div className="p-4 sm:p-6 max-w-xl mx-auto"><AlertBanner type="error" message={error} /></div>;
  if (!data) return null;

  const { profile, attendance, exams, dailyPerformance, ranking, classRoutine, notices, fees } = data;
  const feeSummary = fees?.summary;

  const examTrendData = [...(exams.results || [])]
    .reverse()
    .map((r: any) => ({
      name: r.test_name,
      percentage: r.max_marks > 0 ? Number(((r.marks_obtained / r.max_marks) * 100).toFixed(1)) : 0,
    }));

  const tabs: Array<{ id: StudentTab; label: string; icon: any }> = [
    { id: 'overview', label: 'Overview', icon: GraduationCap },
    { id: 'attendance', label: 'Attendance', icon: CalendarCheck },
    { id: 'exams', label: 'Marks & Rank', icon: FileSpreadsheet },
    { id: 'feedback', label: 'Feedback', icon: TrendingUp },
    { id: 'routine', label: 'Routine & Notices', icon: CalendarDays },
    { id: 'fees', label: 'Fee Status', icon: Wallet },
    { id: 'report', label: 'Report Card', icon: FileDown },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-x-clip">
      {/* Mobile Slide-Over Hamburger Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full shadow-2xl z-10 flex flex-col">
            <div className="px-4 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
              <BrandLogo size="sm" subtitle={profile.institute_name} />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-4 py-3 mx-3 mt-3 rounded-2xl bg-purple-50 dark:bg-purple-950/50 border border-purple-200/70 dark:border-purple-800/50">
              <div className="text-xs font-bold text-purple-800 dark:text-purple-200 truncate">{profile.full_name}</div>
              <div className="text-[11px] text-purple-600 dark:text-purple-300 mt-0.5 flex items-center justify-between gap-2">
                <span className="truncate">{profile.student_id}</span>
                <span className="inline-flex items-center gap-1 shrink-0 font-semibold">
                  <Lock className="w-3 h-3" /> Read-Only
                </span>
              </div>
            </div>

            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {tabs.map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => switchTab(t.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 min-h-[44px] rounded-xl text-sm font-semibold transition-all cursor-pointer ${
                      active
                        ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-md shadow-purple-500/20'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="p-3 border-t border-slate-200/80 dark:border-slate-800 space-y-1.5">
              <Link
                to="/"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-3 px-3.5 py-2.5 min-h-[42px] rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Home className="w-4 h-4" /> Public Homepage
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-3 px-3.5 py-2.5 min-h-[44px] rounded-xl text-sm font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
              >
                <LogOut className="w-4 h-4" /> Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/85 dark:bg-slate-900/85 backdrop-blur-xl border-b border-slate-200/80 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden p-2 min-w-[42px] min-h-[42px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <BrandLogo size="sm" subtitle={profile.institute_name} hideSubtitleOnMobile />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-xs font-semibold text-purple-700 dark:text-purple-300">
              <Lock className="w-3.5 h-3.5" /> Read-Only Student Access
            </div>
            <ThemeToggle />
            <Link
              to="/"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Home className="w-3.5 h-3.5" /> Home
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 text-xs font-bold hover:bg-rose-100 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs (scrollable pill strip on mobile & full bar on desktop) */}
        <div className="max-w-7xl mx-auto px-3 sm:px-6 pb-3 flex items-center gap-1.5 overflow-x-auto">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => switchTab(t.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                  active
                    ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-md shadow-purple-500/20'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {t.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-5 sm:py-6 space-y-6 animate-fade-in-up">
        {/* Welcome Banner */}
        <div className="rounded-2xl sm:rounded-3xl p-4 sm:p-6 bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5 sm:gap-4 min-w-0">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-white/15 backdrop-blur-md flex items-center justify-center shrink-0">
              <User className="w-6 h-6 sm:w-7 sm:h-7" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] sm:text-xs font-semibold text-blue-100 uppercase tracking-wider break-words">
                {profile.student_id} • {profile.batch_name} ({profile.batch_code})
              </div>
              <h1 className="text-xl sm:text-2xl font-display font-extrabold mt-0.5 break-words">
                Welcome, {profile.full_name}
              </h1>
              <p className="text-xs text-blue-100 mt-1 break-words">
                Mentor: {profile.teacher_name} • Subjects: {profile.batch_subjects || 'Assigned Curriculum'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => downloadFile('/api/student/report-card/pdf', `ReportCard-${profile.student_id}.pdf`)}
            className="w-full md:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-white text-indigo-700 font-bold text-xs sm:text-sm shadow-md hover:bg-blue-50 transition-all cursor-pointer shrink-0"
          >
            <FileDown className="w-4 h-4" /> Download PDF Report Card
          </button>
        </div>

        {/* OVERVIEW TAB */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard
                title="Attendance Rate"
                value={`${attendance.percentage}%`}
                subtitle={`${attendance.presentDays} present / ${attendance.totalDays} days`}
                icon={<CalendarCheck className="w-5 h-5" />}
                gradient="from-emerald-500 to-teal-600"
              />
              <StatCard
                title="Batch Rank"
                value={ranking.myRank ? `#${ranking.myRank.rankPosition}` : 'N/A'}
                subtitle={ranking.totalRanked ? `Out of ${ranking.totalRanked} ranked students` : 'No ranked exams'}
                icon={<Trophy className="w-5 h-5" />}
                gradient="from-amber-500 to-orange-600"
              />
              <StatCard
                title="Average Score"
                value={reportCard ? `${reportCard.academics.averagePercentage}%` : '—'}
                subtitle={`${exams.results.length} exam(s) evaluated`}
                icon={<FileSpreadsheet className="w-5 h-5" />}
                gradient="from-indigo-600 to-purple-600"
              />
              <StatCard
                title="Fee Status"
                value={feeSummary ? feeSummary.currentStatus : 'Paid'}
                subtitle={feeSummary ? `${formatCurrency(feeSummary.pendingAmount)} pending` : ''}
                icon={<Wallet className="w-5 h-5" />}
                gradient={feeSummary?.currentStatus === 'Overdue' ? 'from-rose-500 to-pink-600' : 'from-blue-600 to-indigo-600'}
              />
            </div>

            <div className="grid lg:grid-cols-2 gap-6">
              <Card className="p-4 sm:p-5">
                <h3 className="font-display font-bold text-base mb-4">Personal Profile & Batch Info</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <span className="text-slate-500">Student ID</span>
                    <div className="font-bold mt-0.5 break-all">{profile.student_id}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <span className="text-slate-500">Assigned Batch</span>
                    <div className="font-bold mt-0.5">{profile.batch_name}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <span className="text-slate-500">Admission Date</span>
                    <div className="font-bold mt-0.5">{profile.admission_date}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <span className="text-slate-500">Batch Schedule</span>
                    <div className="font-bold mt-0.5">{profile.batch_schedule || 'See Routine tab'}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <span className="text-slate-500">Student Phone</span>
                    <div className="font-bold mt-0.5">{profile.phone}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <span className="text-slate-500">Guardian Phone</span>
                    <div className="font-bold mt-0.5">{profile.guardian_phone}</div>
                  </div>
                </div>
              </Card>

              <Card className="p-4 sm:p-5">
                <h3 className="font-display font-bold text-base mb-4 flex items-center gap-2">
                  <BellRing className="w-5 h-5 text-rose-500 shrink-0" /> Latest Notices for Your Batch
                </h3>
                {notices.length === 0 ? (
                  <p className="text-sm text-slate-500 py-6 text-center">No notices posted.</p>
                ) : (
                  <div className="space-y-2.5">
                    {notices.slice(0, 3).map((n: any) => (
                      <div key={n.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={n.priority === 'Urgent' ? 'red' : n.priority === 'Important' ? 'amber' : 'blue'}>
                            {n.priority}
                          </Badge>
                          <span className="text-xs font-bold">{n.title}</span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-2">{n.content}</p>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}

        {/* ATTENDANCE TAB */}
        {activeTab === 'attendance' && (
          <Card className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-lg">My Attendance History</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Present: <strong>{attendance.presentDays}</strong> • Absent: <strong>{attendance.absentDays}</strong> • Overall:{' '}
                  <strong className="text-emerald-600">{attendance.percentage}%</strong>
                </p>
              </div>
              <Badge variant={attendance.percentage >= 75 ? 'green' : 'amber'}>
                {attendance.percentage}% Attendance
              </Badge>
            </div>

            {/* Mobile Card List */}
            <div className="sm:hidden space-y-2.5">
              {attendance.records.map((r: any) => (
                <div
                  key={r.id}
                  className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-sm">{r.attendance_date}</div>
                    <div className="text-xs text-slate-500 truncate">{r.remarks || 'No remarks'}</div>
                  </div>
                  <Badge variant={r.status === 'Present' ? 'green' : 'red'}>{r.status}</Badge>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase text-slate-500">
                    <th className="py-3 px-3">Date</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                  {attendance.records.map((r: any) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-3 font-medium">{r.attendance_date}</td>
                      <td className="py-2.5 px-3">
                        <Badge variant={r.status === 'Present' ? 'green' : 'red'}>{r.status}</Badge>
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-500">{r.remarks || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {/* EXAMS & RANKING TAB */}
        {activeTab === 'exams' && (
          <div className="space-y-6">
            {examTrendData.length > 0 && (
              <Card className="p-4 sm:p-5">
                <h3 className="font-display font-bold text-base mb-4">My Examination Performance Trend (%)</h3>
                <div className="h-56 sm:h-64 min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={examTrendData} margin={{ top: 5, right: 12, left: -16, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} stroke="#64748b" />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} stroke="#64748b" />
                      <Tooltip contentStyle={{ borderRadius: '12px', border: 'none', backgroundColor: 'rgba(15,23,42,0.92)', color: '#fff' }} />
                      <Line type="monotone" dataKey="percentage" name="Score %" stroke="#7c3aed" strokeWidth={3} dot={{ r: 4 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            )}

            <div className="grid lg:grid-cols-2 gap-6">
              <Card className="p-4 sm:p-5">
                <h3 className="font-display font-bold text-base mb-4">Examination Results</h3>
                {exams.results.length === 0 ? (
                  <p className="text-sm text-slate-500">No exam marks published yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {exams.results.map((r: any) => (
                      <div key={r.test_id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-sm">{r.test_name}</div>
                          <div className="text-xs text-slate-500">{r.subject} • {r.test_date}</div>
                          {r.remarks && <div className="text-xs text-indigo-600 dark:text-indigo-400 mt-1">"{r.remarks}"</div>}
                        </div>
                        <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                          <div className="font-extrabold text-indigo-600 dark:text-indigo-400">
                            {r.marks_obtained}/{r.max_marks}
                          </div>
                          {r.rank_position && (
                            <Badge variant="purple">Rank #{r.rank_position}{r.is_tied ? ' (Tied)' : ''}</Badge>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="p-4 sm:p-5">
                <h3 className="font-display font-bold text-base mb-4 flex items-center gap-2">
                  <Trophy className="w-5 h-5 text-amber-500 shrink-0" /> Batch Leaderboard ({profile.batch_name})
                </h3>
                {ranking.leaderboard.length === 0 ? (
                  <p className="text-sm text-slate-500">No batch rankings available yet.</p>
                ) : (
                  <div className="space-y-2">
                    {ranking.leaderboard.map((entry: any) => (
                      <div
                        key={entry.studentCode}
                        className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm ${
                          entry.isSelf
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-300 dark:border-indigo-700 font-bold'
                            : 'bg-slate-50 dark:bg-slate-800/50'
                        }`}
                      >
                        <div className="min-w-0 truncate">
                          <span className="text-indigo-600 dark:text-indigo-400 font-extrabold mr-2">
                            #{entry.rankPosition}
                          </span>
                          <span>{entry.studentName}</span>
                          {entry.isSelf && <span className="ml-2 text-xs text-purple-600">(You)</span>}
                          {entry.isTied && <span className="ml-1 text-[10px] text-slate-500">(Tied)</span>}
                        </div>
                        <Badge variant={entry.isSelf ? 'purple' : 'blue'} className="shrink-0">{entry.percentage}%</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}

        {/* DAILY PERFORMANCE & FEEDBACK TAB */}
        {activeTab === 'feedback' && (
          <Card className="p-4 sm:p-5 space-y-4">
            <h3 className="font-display font-bold text-lg">Daily Performance & Teacher Feedback</h3>
            {dailyPerformance.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">No daily feedback entries recorded yet.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {dailyPerformance.map((p: any) => (
                  <div key={p.id} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-500">
                      <span>{p.record_date}</span>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant={p.homework_status === 'Completed' ? 'green' : 'amber'}>HW: {p.homework_status}</Badge>
                        <Badge variant="purple">Score: {p.performance_score}/10</Badge>
                      </div>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-200">"{p.comments || 'Good participation in class.'}"</p>
                    <div className="text-xs text-slate-500">Classroom Participation: {p.participation_score} / 5</div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}

        {/* ROUTINE & NOTICES TAB */}
        {activeTab === 'routine' && (
          <div className="grid lg:grid-cols-2 gap-6">
            <Card className="p-4 sm:p-5">
              <h3 className="font-display font-bold text-base mb-4 flex items-center gap-2">
                <CalendarDays className="w-5 h-5 text-indigo-500 shrink-0" /> My Batch Timetable ({profile.batch_name})
              </h3>
              {classRoutine.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">No class schedule published for your batch.</p>
              ) : (
                <div className="space-y-3">
                  {classRoutine.map((r: any) => (
                    <div key={r.id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Badge variant="purple">{r.day_of_week}</Badge>
                        <span className="text-xs text-slate-500 inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" /> {r.start_time} – {r.end_time}
                        </span>
                      </div>
                      <div className="font-bold text-sm mt-2">{r.subject}</div>
                      <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-3">
                        <span>Instructor: {r.instructor_name}</span>
                        <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" /> {r.room}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="p-4 sm:p-5">
              <h3 className="font-display font-bold text-base mb-4 flex items-center gap-2">
                <BellRing className="w-5 h-5 text-rose-500 shrink-0" /> Notice Board
              </h3>
              {notices.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">No notices published.</p>
              ) : (
                <div className="space-y-3">
                  {notices.map((n: any) => (
                    <div key={n.id} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                      <div className="flex flex-wrap gap-1.5 mb-1.5">
                        <Badge variant={n.priority === 'Urgent' ? 'red' : n.priority === 'Important' ? 'amber' : 'blue'}>
                          {n.priority}
                        </Badge>
                        <Badge variant="purple">{n.category}</Badge>
                        <Badge variant="slate">{n.batch_name}</Badge>
                      </div>
                      <h4 className="font-bold text-sm">{n.title}</h4>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{n.content}</p>
                      <div className="text-[10px] text-slate-400 mt-2">{n.published_at}</div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        )}

        {/* FEES TAB */}
        {activeTab === 'fees' && feeSummary && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
              <StatCard title="Course Fee" value={formatCurrency(feeSummary.totalCourseFee)} icon={<Wallet className="w-4 h-4" />} gradient="from-blue-600 to-indigo-600" />
              <StatCard title="Monthly Fee" value={formatCurrency(feeSummary.monthlyFee)} icon={<Wallet className="w-4 h-4" />} gradient="from-indigo-600 to-purple-600" />
              <StatCard title="Total Paid" value={formatCurrency(feeSummary.totalPaid)} icon={<Wallet className="w-4 h-4" />} gradient="from-emerald-500 to-teal-600" />
              <StatCard title="Pending Amount" value={formatCurrency(feeSummary.pendingAmount)} icon={<Wallet className="w-4 h-4" />} gradient="from-amber-500 to-orange-600" />
              <StatCard
                title="Payment Status"
                value={feeSummary.currentStatus}
                subtitle={feeSummary.nextDueDate ? `Due: ${feeSummary.nextDueDate}` : 'All clear'}
                icon={<Wallet className="w-4 h-4" />}
                gradient={feeSummary.currentStatus === 'Overdue' ? 'from-rose-500 to-pink-600' : 'from-emerald-500 to-green-600'}
              />
            </div>

            <div className="grid lg:grid-cols-2 gap-6">
              <Card className="p-4 sm:p-5">
                <h3 className="font-display font-bold text-base mb-4">Monthly Billing Schedule</h3>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden text-xs sm:text-sm">
                  {fees.dues.map((d: any) => (
                    <div key={d.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3">
                      <div>
                        <div className="font-bold">{d.billing_month}</div>
                        <div className="text-xs text-slate-500">Due Date: {d.due_date}</div>
                      </div>
                      <div className="flex items-center justify-between sm:justify-end gap-3">
                        <span className="text-xs font-medium">{formatCurrency(d.amount_paid)} / {formatCurrency(d.amount_due)}</span>
                        <Badge variant={d.status === 'Paid' ? 'green' : d.status === 'Overdue' ? 'red' : 'amber'}>{d.status}</Badge>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>

              <Card className="p-4 sm:p-5">
                <h3 className="font-display font-bold text-base mb-4">Payment History</h3>
                {fees.payments.length === 0 ? (
                  <p className="text-sm text-slate-500">No payments recorded yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {fees.payments.map((p: any) => (
                      <div key={p.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs">
                        <div className="min-w-0">
                          <div className="font-bold break-all">{p.receipt_no}</div>
                          <div className="text-slate-500">{p.payment_date} • {p.payment_method} {p.note ? `— ${p.note}` : ''}</div>
                        </div>
                        <strong className="text-emerald-600 text-sm shrink-0">{formatCurrency(p.amount)}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}

        {/* REPORT CARD TAB */}
        {activeTab === 'report' && reportCard && (
          <Card className="p-4 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h3 className="font-display font-bold text-lg sm:text-xl">{reportCard.student.fullName} — Official Report Card</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {reportCard.student.studentCode} • {reportCard.student.batchName} • Mentor: {reportCard.student.teacherName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => downloadFile('/api/student/report-card/pdf', `ReportCard-${profile.student_id}.pdf`)}
                className={`${btnPrimary} w-full sm:w-auto`}
              >
                <FileDown className="w-4 h-4" /> Download PDF Report Card
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40">
                <div className="text-xs text-slate-500">Attendance</div>
                <div className="text-lg sm:text-xl font-bold text-emerald-600">{reportCard.attendance.percentage}%</div>
              </div>
              <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40">
                <div className="text-xs text-slate-500">Average Score</div>
                <div className="text-lg sm:text-xl font-bold text-indigo-600">{reportCard.academics.averagePercentage}%</div>
              </div>
              <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/40">
                <div className="text-xs text-slate-500">Batch Rank</div>
                <div className="text-lg sm:text-xl font-bold text-purple-600">
                  {reportCard.academics.batchRank ? `#${reportCard.academics.batchRank}` : 'N/A'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40">
                <div className="text-xs text-slate-500">Grade</div>
                <div className="text-xs sm:text-sm font-bold text-blue-600 mt-1 break-words">{reportCard.academics.overallGrade}</div>
              </div>
            </div>

            {reportCard.academics.subjectWise.length > 0 && (
              <div>
                <h4 className="font-display font-bold text-sm mb-2">Subject-Wise Marks</h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {reportCard.academics.subjectWise.map((sub: any) => (
                    <div key={sub.subject} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
                      <div className="font-bold">{sub.subject}</div>
                      <div className="text-slate-500 mt-0.5">{sub.marksObtained} / {sub.maxMarks} ({sub.percentage}%)</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="p-4 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-900 text-xs">
              <strong>Overall Summary:</strong> {reportCard.academics.overallSummary}
            </div>
          </Card>
        )}
      </main>
    </div>
  );
};
