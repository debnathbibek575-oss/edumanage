import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  Layers,
  CalendarCheck,
  FileSpreadsheet,
  TrendingUp,
  Wallet,
  AlertTriangle,
  Activity,
  ArrowRight,
  MessageSquareMore,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  AreaChart,
  Area,
} from 'recharts';
import { apiFetch, formatCurrency } from '../../lib/api';
import { Badge, Card, LoadingState, StatCard, AlertBanner } from '../../components/UI';

interface DashboardPayload {
  stats: {
    totalStudents: number;
    totalBatches: number;
    todaysAttendance: { present: number; totalMarked: number; percentage: number };
    upcomingTestsCount: number;
    averagePerformance: number;
    totalFeesCollected: number;
    pendingFees: number;
    overdueOverTwoMonthsCount: number;
  };
  upcomingTests: Array<{
    id: number;
    name: string;
    subject: string;
    test_date: string;
    max_marks: number;
    batch_name: string;
  }>;
  recentActivities: Array<{
    id: number;
    actor_name: string;
    action_type: string;
    description: string;
    created_at: string;
  }>;
  charts: {
    batchDistribution: Array<{ name: string; batch_code: string; students: number }>;
    attendanceTrend: Array<{ date: string; present: number; absent: number }>;
  };
}

export const OverviewPage: React.FC = () => {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<DashboardPayload>('/api/teacher/dashboard')
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState message="Loading institute overview..." />;
  if (error) return <AlertBanner type="error" message={error} />;
  if (!data) return null;

  const { stats, upcomingTests, recentActivities, charts } = data;

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-extrabold text-slate-900 dark:text-white">
            Teacher Dashboard Overview
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Real-time snapshot of batches, attendance, exams, fees, and student performance.
          </p>
        </div>

        {stats.overdueOverTwoMonthsCount > 0 && (
          <Link
            to="/teacher/fees"
            className="inline-flex items-center justify-between sm:justify-start gap-2 px-4 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs font-bold hover:bg-amber-100 transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <MessageSquareMore className="w-4 h-4 text-amber-600 shrink-0" />
              <span>{stats.overdueOverTwoMonthsCount} student(s) with 1+ unpaid month — Review WhatsApp Alerts</span>
            </span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </Link>
        )}
      </div>

      {/* 8 Dashboard Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title="Total Students"
          value={stats.totalStudents}
          subtitle="Active enrolled learners"
          icon={<Users className="w-5 h-5" />}
          gradient="from-blue-600 to-cyan-500"
        />
        <StatCard
          title="Total Batches"
          value={stats.totalBatches}
          subtitle="Active coaching batches"
          icon={<Layers className="w-5 h-5" />}
          gradient="from-indigo-600 to-blue-600"
        />
        <StatCard
          title="Today's Attendance"
          value={`${stats.todaysAttendance.percentage}%`}
          subtitle={`${stats.todaysAttendance.present} / ${stats.todaysAttendance.totalMarked} marked present`}
          icon={<CalendarCheck className="w-5 h-5" />}
          gradient="from-emerald-500 to-teal-600"
        />
        <StatCard
          title="Upcoming Tests"
          value={stats.upcomingTestsCount}
          subtitle="Scheduled examinations"
          icon={<FileSpreadsheet className="w-5 h-5" />}
          gradient="from-violet-600 to-purple-600"
        />
        <StatCard
          title="Avg Student Performance"
          value={`${stats.averagePerformance}%`}
          subtitle="Across evaluated tests"
          icon={<TrendingUp className="w-5 h-5" />}
          gradient="from-fuchsia-600 to-purple-600"
        />
        <StatCard
          title="Total Fees Collected"
          value={formatCurrency(stats.totalFeesCollected)}
          subtitle="Verified fee receipts"
          icon={<Wallet className="w-5 h-5" />}
          gradient="from-green-500 to-emerald-600"
        />
        <StatCard
          title="Pending Fees"
          value={formatCurrency(stats.pendingFees)}
          subtitle={`${stats.overdueOverTwoMonthsCount} student(s) 1+ month unpaid`}
          icon={<AlertTriangle className="w-5 h-5" />}
          gradient="from-amber-500 to-orange-600"
        />
        <StatCard
          title="Recent Activities"
          value={recentActivities.length}
          subtitle="Logged institute events"
          icon={<Activity className="w-5 h-5" />}
          gradient="from-sky-500 to-indigo-600"
        />
      </div>

      {/* Charts Row */}
      <div className="grid lg:grid-cols-2 gap-6">
        <Card className="p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="min-w-0">
              <h3 className="font-display font-bold text-slate-900 dark:text-white truncate">Batch-Wise Student Distribution</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Active enrollment per coaching batch</p>
            </div>
            <Link to="/teacher/batches" className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0">
              Manage Batches
            </Link>
          </div>
          <div className="h-56 sm:h-64 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.batchDistribution} margin={{ top: 5, right: 8, left: -18, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="#64748b" />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} stroke="#64748b" />
                <Tooltip
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid rgba(148,163,184,0.2)',
                    backgroundColor: 'rgba(15,23,42,0.92)',
                    color: '#fff',
                  }}
                />
                <Bar dataKey="students" name="Students" fill="#6366f1" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="min-w-0">
              <h3 className="font-display font-bold text-slate-900 dark:text-white truncate">7-Day Attendance Trend</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Daily Present vs Absent count</p>
            </div>
            <Link to="/teacher/attendance" className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0">
              Mark Today
            </Link>
          </div>
          <div className="h-56 sm:h-64 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={charts.attendanceTrend} margin={{ top: 5, right: 8, left: -18, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis dataKey="date" tick={{ fontSize: 10 }} stroke="#64748b" />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} stroke="#64748b" />
                <Tooltip
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid rgba(148,163,184,0.2)',
                    backgroundColor: 'rgba(15,23,42,0.92)',
                    color: '#fff',
                  }}
                />
                <Area type="monotone" dataKey="present" name="Present" stroke="#10b981" fill="#10b981" fillOpacity={0.22} strokeWidth={2.5} />
                <Area type="monotone" dataKey="absent" name="Absent" stroke="#f43f5e" fill="#f43f5e" fillOpacity={0.18} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Upcoming Tests & Recent Activity */}
      <div className="grid lg:grid-cols-2 gap-6">
        <Card className="p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display font-bold text-slate-900 dark:text-white">Upcoming Examinations</h3>
            <Link to="/teacher/exams" className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">
              View All Tests
            </Link>
          </div>
          {upcomingTests.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">No upcoming tests scheduled yet.</p>
          ) : (
            <div className="space-y-3">
              {upcomingTests.map((t) => (
                <div
                  key={t.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-800"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-900 dark:text-white">{t.name}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {t.batch_name} • {t.subject} • Max {t.max_marks} marks
                    </div>
                  </div>
                  <Badge variant="purple" className="self-start sm:self-center shrink-0">{t.test_date}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display font-bold text-slate-900 dark:text-white">Recent Institute Activities</h3>
          </div>
          {recentActivities.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">No recent activity logged.</p>
          ) : (
            <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
              {recentActivities.map((act) => (
                <div
                  key={act.id}
                  className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/50 dark:border-slate-800"
                >
                  <div className="w-2 h-2 rounded-full bg-indigo-500 mt-1.5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 font-medium">{act.description}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {act.actor_name} • {act.created_at}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
