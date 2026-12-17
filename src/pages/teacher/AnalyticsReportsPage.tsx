import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  FileDown,
  FileSpreadsheet,
  Database,
  Upload,
  HardDriveDownload,
  Share2,
  Award,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { apiFetch, downloadFile, formatCurrency } from '../../lib/api';
import {
  AlertBanner,
  Badge,
  Card,
  LoadingState,
  btnPrimary,
  btnSecondary,
  inputClass,
} from '../../components/UI';

const PIE_COLORS = ['#3b82f6', '#7c3aed', '#10b981', '#f59e0b', '#ec4899'];

export const AnalyticsReportsPage: React.FC = () => {
  const [analytics, setAnalytics] = useState<any>(null);
  const [students, setStudents] = useState<any[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [reportPreview, setReportPreview] = useState<any>(null);
  const [backups, setBackups] = useState<any[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadData = async () => {
    try {
      const [aRes, sRes, bRes] = await Promise.all([
        apiFetch('/api/teacher/analytics'),
        apiFetch<{ students: any[] }>('/api/teacher/students'),
        apiFetch<{ backups: any[] }>('/api/teacher/backups'),
      ]);
      setAnalytics(aRes);
      setStudents(sRes.students);
      setBackups(bRes.backups);
      if (sRes.students[0] && !selectedStudentId) {
        const firstId = String(sRes.students[0].id);
        setSelectedStudentId(firstId);
        const rc = await apiFetch<{ reportCard: any }>(`/api/teacher/report-cards/${firstId}`);
        setReportPreview(rc.reportCard);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load analytics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSelectStudent = async (sid: string) => {
    setSelectedStudentId(sid);
    if (!sid) return;
    try {
      const rc = await apiFetch<{ reportCard: any }>(`/api/teacher/report-cards/${sid}`);
      setReportPreview(rc.reportCard);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load report card');
    }
  };

  const handleShareReportCard = async () => {
    if (!reportPreview) return;
    const summaryText =
      `${reportPreview.student.instituteName} — Report Card\n` +
      `Student: ${reportPreview.student.fullName} (${reportPreview.student.studentCode})\n` +
      `Batch: ${reportPreview.student.batchName}\n` +
      `Attendance: ${reportPreview.attendance.percentage}%\n` +
      `Average Score: ${reportPreview.academics.averagePercentage}%\n` +
      `Batch Rank: ${reportPreview.academics.batchRank ? `#${reportPreview.academics.batchRank}` : 'N/A'}\n` +
      `Grade: ${reportPreview.academics.overallGrade}`;

    if (navigator.share) {
      try {
        await navigator.share({ title: `${reportPreview.student.fullName} Report Card`, text: summaryText });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    await navigator.clipboard.writeText(summaryText);
    setSuccess('Copied formatted student report card summary to clipboard for sharing!');
  };

  const handleCreateSnapshot = async () => {
    try {
      const res = await apiFetch<{ filename: string }>('/api/teacher/backups/snapshot', { method: 'POST' });
      setSuccess(`Created SQLite backup snapshot: ${res.filename}`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Snapshot failed');
    }
  };

  const handleRestoreJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!window.confirm('Restore your institute data from this JSON backup? Current records under your teacher account will be replaced by the backup.')) {
      e.target.value = '';
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await apiFetch('/api/teacher/backups/restore-json', {
        method: 'POST',
        body: JSON.stringify(parsed),
      });
      setSuccess('Successfully restored institute records from backup JSON!');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed');
    } finally {
      e.target.value = '';
    }
  };

  if (loading) return <LoadingState message="Loading analytics, report cards & backup tools..." />;
  if (!analytics) return null;

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-extrabold text-slate-900 dark:text-white">
            Analytics, Report Cards & Backups
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Visual performance & fee analytics, individual PDF report cards, Excel/PDF exports, and database backup recovery.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2">
          <button
            type="button"
            onClick={() => downloadFile('/api/teacher/analytics/export/pdf', 'EduManage-Analytics-Report.pdf')}
            className={btnSecondary}
          >
            <FileDown className="w-4 h-4 text-rose-500" /> Export PDF Report
          </button>
          <button
            type="button"
            onClick={() => downloadFile('/api/teacher/analytics/export/excel', 'EduManage-Coaching-Data.xlsx')}
            className={btnPrimary}
          >
            <FileSpreadsheet className="w-4 h-4" /> Export Excel (.xlsx)
          </button>
        </div>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      {/* Analytics Charts Grid */}
      <div className="grid lg:grid-cols-2 gap-6">
        <Card className="p-4 sm:p-5">
          <h3 className="font-display font-bold text-base mb-1">Batch-Wise Student Distribution</h3>
          <p className="text-xs text-slate-500 mb-3">Proportional student split across batches</p>
          <div className="h-52 sm:h-60 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={analytics.batchDistribution}
                  dataKey="studentCount"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={45}
                  outerRadius={78}
                  paddingAngle={4}
                >
                  {(analytics.batchDistribution || []).map((_: any, i: number) => (
                    <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap justify-center gap-x-4 gap-y-1.5 mt-2">
            {(analytics.batchDistribution || []).map((b: any, i: number) => (
              <div key={b.batch_code || b.name} className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} />
                <span>{b.name} ({b.studentCount})</span>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-4 sm:p-5">
          <h3 className="font-display font-bold text-base mb-1">Test Performance Trends</h3>
          <p className="text-xs text-slate-500 mb-4">Average batch percentage across conducted examinations</p>
          <div className="h-56 sm:h-64 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={analytics.testPerformanceTrends} margin={{ top: 5, right: 8, left: -18, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis dataKey="testName" tick={{ fontSize: 10 }} stroke="#64748b" />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} stroke="#64748b" />
                <Tooltip
                  contentStyle={{ borderRadius: '12px', border: 'none', backgroundColor: 'rgba(15,23,42,0.92)', color: '#fff' }}
                />
                <Line type="monotone" dataKey="avgPercentage" name="Avg Score (%)" stroke="#7c3aed" strokeWidth={3} dot={{ r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-4 sm:p-5">
          <h3 className="font-display font-bold text-base mb-1">Daily Attendance Rate (%)</h3>
          <p className="text-xs text-slate-500 mb-4">Percentage of students present across recorded days</p>
          <div className="h-56 sm:h-64 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.dailyAttendance} margin={{ top: 5, right: 8, left: -18, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis dataKey="date" tick={{ fontSize: 10 }} stroke="#64748b" />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} stroke="#64748b" />
                <Tooltip
                  contentStyle={{ borderRadius: '12px', border: 'none', backgroundColor: 'rgba(15,23,42,0.92)', color: '#fff' }}
                />
                <Bar dataKey="rate" name="Attendance %" fill="#3b82f6" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-4 sm:p-5">
          <h3 className="font-display font-bold text-base mb-1">Monthly Fee Collection (₹)</h3>
          <p className="text-xs text-slate-500 mb-4">
            Collected: <strong>{formatCurrency(analytics.overview.totalCollected)}</strong> • Pending:{' '}
            <strong className="text-amber-600">{formatCurrency(analytics.overview.totalPendingFees)}</strong>
          </p>
          <div className="h-56 sm:h-64 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.monthlyFeeCollection} margin={{ top: 5, right: 8, left: -12, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} stroke="#64748b" />
                <YAxis tick={{ fontSize: 11 }} stroke="#64748b" />
                <Tooltip
                  contentStyle={{ borderRadius: '12px', border: 'none', backgroundColor: 'rgba(15,23,42,0.92)', color: '#fff' }}
                />
                <Bar dataKey="collected" name="Collected (₹)" fill="#10b981" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Top Performing Students */}
      <Card className="p-5">
        <h3 className="font-display font-bold text-base mb-4 flex items-center gap-2">
          <Award className="w-5 h-5 text-amber-500" /> Top Performing Students Across Batches
        </h3>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {(analytics.topPerformers || []).map((tp: any, i: number) => (
            <div
              key={tp.studentId}
              className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800"
            >
              <div>
                <div className="font-bold text-sm">{i + 1}. {tp.fullName}</div>
                <div className="text-xs text-slate-500">{tp.batchName} • {tp.testsTaken} test(s)</div>
              </div>
              <Badge variant="purple">{tp.percentage}%</Badge>
            </div>
          ))}
        </div>
      </Card>

      {/* Individual Student PDF Report Card Generator */}
      <Card className="p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="font-display font-bold text-lg flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-indigo-500" /> Individual Student Report Card (PDF)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Preview, download as PDF, or share individual academic report cards with parents and students.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full sm:w-auto">
            <select
              value={selectedStudentId}
              onChange={(e) => handleSelectStudent(e.target.value)}
              className={`${inputClass} sm:w-64`}
            >
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name} ({s.student_id})
                </option>
              ))}
            </select>
            {selectedStudentId && (
              <div className="grid grid-cols-2 sm:flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      `/api/teacher/report-cards/${selectedStudentId}/pdf`,
                      `ReportCard-${reportPreview?.student?.studentCode || selectedStudentId}.pdf`
                    )
                  }
                  className={btnPrimary}
                >
                  <FileDown className="w-4 h-4" /> Download PDF
                </button>
                <button type="button" onClick={handleShareReportCard} className={btnSecondary}>
                  <Share2 className="w-4 h-4" /> Share
                </button>
              </div>
            )}
          </div>
        </div>

        {reportPreview && (
          <div className="p-5 rounded-2xl border border-indigo-200/80 dark:border-indigo-900/60 bg-gradient-to-br from-blue-50/50 via-white to-purple-50/50 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/30 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h4 className="font-display font-extrabold text-lg">{reportPreview.student.fullName}</h4>
                <p className="text-xs text-slate-500">
                  ID: {reportPreview.student.studentCode} • Batch: {reportPreview.student.batchName}
                </p>
              </div>
              <Badge variant="purple">{reportPreview.academics.overallGrade}</Badge>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700">
                <div className="text-[11px] text-slate-500 uppercase font-bold">Attendance</div>
                <div className="text-xl font-extrabold text-emerald-600">{reportPreview.attendance.percentage}%</div>
              </div>
              <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700">
                <div className="text-[11px] text-slate-500 uppercase font-bold">Average %</div>
                <div className="text-xl font-extrabold text-indigo-600">{reportPreview.academics.averagePercentage}%</div>
              </div>
              <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700">
                <div className="text-[11px] text-slate-500 uppercase font-bold">Batch Rank</div>
                <div className="text-xl font-extrabold text-purple-600">
                  {reportPreview.academics.batchRank ? `#${reportPreview.academics.batchRank}` : 'N/A'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700">
                <div className="text-[11px] text-slate-500 uppercase font-bold">Tests Taken</div>
                <div className="text-xl font-extrabold text-blue-600">{reportPreview.academics.testsTaken}</div>
              </div>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300">
              <strong>Performance Summary:</strong> {reportPreview.academics.overallSummary}
            </p>
          </div>
        )}
      </Card>

      {/* Database Backup & Recovery Center */}
      <Card className="p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="font-display font-bold text-lg flex items-center gap-2">
              <Database className="w-5 h-5 text-emerald-500" /> Database Backup & Data Recovery
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Create consistent SQLite snapshots, download your institute JSON archive, or restore from a JSON backup file.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2">
            <button type="button" onClick={handleCreateSnapshot} className={btnSecondary}>
              <Database className="w-4 h-4 text-indigo-500" /> Create SQLite Snapshot
            </button>
            <button
              type="button"
              onClick={() => downloadFile('/api/teacher/backups/export-json', 'edumanage-backup.json')}
              className={btnPrimary}
            >
              <HardDriveDownload className="w-4 h-4" /> Download JSON Backup
            </button>
            <label className={`${btnSecondary} cursor-pointer`}>
              <Upload className="w-4 h-4 text-emerald-500" /> Restore JSON
              <input type="file" accept="application/json" onChange={handleRestoreJsonFile} className="hidden" />
            </label>
          </div>
        </div>

        {backups.length > 0 && (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden text-xs">
            {backups.slice(0, 6).map((b) => (
              <div key={b.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 px-4 py-2.5 bg-slate-50/70 dark:bg-slate-900">
                <div className="min-w-0">
                  <span className="font-bold break-all">{b.filename}</span>
                  <span className="ml-2 text-slate-500">({b.backup_type})</span>
                </div>
                <div className="text-slate-500 shrink-0">
                  {(b.size_bytes / 1024).toFixed(1)} KB • {b.created_at}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
