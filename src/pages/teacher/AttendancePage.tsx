import React, { useEffect, useState } from 'react';
import { CalendarCheck, Check, X, Save, CalendarDays, Users } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  AlertBanner,
  Badge,
  Card,
  EmptyState,
  LoadingState,
  btnPrimary,
  btnSecondary,
  inputClass,
} from '../../components/UI';

interface Batch {
  id: number;
  name: string;
  batch_code: string;
}

interface RosterItem {
  student_id: number;
  student_code: string;
  full_name: string;
  batch_id: number | null;
  batch_name: string;
  attendance_id: number | null;
  status: 'Present' | 'Absent' | null;
  remarks: string | null;
}

interface MonthlyReportRow {
  student_id: number;
  student_code: string;
  full_name: string;
  batch_name: string;
  total_days: number;
  present_days: number;
  absent_days: number;
}

interface AttendanceHistoryRow {
  id: number;
  student_code: string;
  full_name: string;
  batch_name: string;
  attendance_date: string;
  status: 'Present' | 'Absent';
  remarks: string;
}

export const AttendancePage: React.FC = () => {
  const [tab, setTab] = useState<'daily' | 'monthly'>('daily');
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchId, setBatchId] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));

  const [roster, setRoster] = useState<RosterItem[]>([]);
  const [draft, setDraft] = useState<Record<number, { status: 'Present' | 'Absent'; remarks: string }>>({});
  const [monthlyReport, setMonthlyReport] = useState<MonthlyReportRow[]>([]);
  const [monthlyRecords, setMonthlyRecords] = useState<AttendanceHistoryRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    apiFetch<{ batches: Batch[] }>('/api/teacher/batches')
      .then((res) => setBatches(res.batches))
      .catch(() => {});
  }, []);

  const loadAttendance = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (batchId) qs.set('batchId', batchId);
      if (tab === 'daily') {
        qs.set('date', date);
        const res = await apiFetch<{ roster: RosterItem[] }>(`/api/teacher/attendance?${qs.toString()}`);
        setRoster(res.roster);
        const nextDraft: Record<number, { status: 'Present' | 'Absent'; remarks: string }> = {};
        for (const r of res.roster) {
          nextDraft[r.student_id] = {
            status: r.status || 'Present',
            remarks: r.remarks || '',
          };
        }
        setDraft(nextDraft);
      } else {
        qs.set('month', month);
        const res = await apiFetch<{ report: MonthlyReportRow[]; records: AttendanceHistoryRow[] }>(
          `/api/teacher/attendance?${qs.toString()}`
        );
        setMonthlyReport(res.report);
        setMonthlyRecords(res.records);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load attendance');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAttendance();
  }, [tab, batchId, date, month]);

  const markAll = (status: 'Present' | 'Absent') => {
    const next: Record<number, { status: 'Present' | 'Absent'; remarks: string }> = {};
    for (const r of roster) {
      next[r.student_id] = { status, remarks: draft[r.student_id]?.remarks || '' };
    }
    setDraft(next);
  };

  const handleSaveDaily = async () => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const entries = roster
        .filter((r) => r.batch_id !== null)
        .map((r) => ({
          studentId: r.student_id,
          status: draft[r.student_id]?.status || 'Present',
          remarks: draft[r.student_id]?.remarks || '',
        }));
      await apiFetch('/api/teacher/attendance/bulk', {
        method: 'POST',
        body: JSON.stringify({ date, entries }),
      });
      setSuccess(`Saved attendance for ${entries.length} student(s) on ${date}.`);
      await loadAttendance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save attendance');
    } finally {
      setSaving(false);
    }
  };

  const toggleHistoryRecord = async (rec: AttendanceHistoryRow) => {
    const nextStatus = rec.status === 'Present' ? 'Absent' : 'Present';
    try {
      await apiFetch(`/api/teacher/attendance/${rec.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: nextStatus, remarks: rec.remarks || '' }),
      });
      setSuccess(`Corrected ${rec.full_name} (${rec.attendance_date}) to ${nextStatus}.`);
      await loadAttendance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update record');
    }
  };

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-extrabold text-slate-900 dark:text-white">Attendance Management</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Record daily attendance, review monthly percentages, and edit past attendance entries anytime.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:inline-flex p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setTab('daily')}
            className={`px-3 sm:px-4 py-2 min-h-[38px] rounded-lg text-xs font-bold transition-all cursor-pointer ${
              tab === 'daily'
                ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Daily Marking
          </button>
          <button
            type="button"
            onClick={() => setTab('monthly')}
            className={`px-3 sm:px-4 py-2 min-h-[38px] rounded-lg text-xs font-bold transition-all cursor-pointer ${
              tab === 'monthly'
                ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Monthly Reports & Edit
          </button>
        </div>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      <Card className="p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="flex flex-col sm:flex-row gap-3 flex-1">
          <select value={batchId} onChange={(e) => setBatchId(e.target.value)} className={`${inputClass} sm:w-64`}>
            <option value="">All Batches</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.batch_code})
              </option>
            ))}
          </select>

          {tab === 'daily' ? (
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${inputClass} sm:w-48`} />
          ) : (
            <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={`${inputClass} sm:w-48`} />
          )}
        </div>

        {tab === 'daily' && roster.length > 0 && (
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <button type="button" onClick={() => markAll('Present')} className={`${btnSecondary} py-2 text-xs`}>
              <Check className="w-3.5 h-3.5 text-emerald-500" /> All Present
            </button>
            <button type="button" onClick={() => markAll('Absent')} className={`${btnSecondary} py-2 text-xs`}>
              <X className="w-3.5 h-3.5 text-rose-500" /> All Absent
            </button>
            <button type="button" disabled={saving} onClick={handleSaveDaily} className={`${btnPrimary} py-2 col-span-2 sm:col-span-1`}>
              <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Attendance'}
            </button>
          </div>
        )}
      </Card>

      {loading ? (
        <LoadingState message="Loading attendance records..." />
      ) : tab === 'daily' ? (
        roster.length === 0 ? (
          <EmptyState
            icon={<Users className="w-7 h-7" />}
            title="No Students in Selection"
            description="Assign students to this batch or select All Batches to mark daily attendance."
          />
        ) : (
          <>
            {/* Mobile Daily Marking Cards */}
            <div className="md:hidden space-y-3">
              {roster.map((r) => {
                const entry = draft[r.student_id] || { status: 'Present', remarks: '' };
                return (
                  <Card key={r.student_id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white truncate">{r.full_name}</div>
                        <div className="text-xs text-slate-500">{r.student_code}</div>
                      </div>
                      <Badge variant={r.batch_id ? 'blue' : 'slate'} className="shrink-0">{r.batch_name}</Badge>
                    </div>

                    {r.batch_id ? (
                      <div className="grid grid-cols-2 rounded-xl p-1 bg-slate-100 dark:bg-slate-800 gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              [r.student_id]: { ...entry, status: 'Present' },
                            }))
                          }
                          className={`py-2.5 min-h-[40px] rounded-lg text-xs font-bold transition-all cursor-pointer ${
                            entry.status === 'Present'
                              ? 'bg-emerald-600 text-white shadow-sm'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          Present
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              [r.student_id]: { ...entry, status: 'Absent' },
                            }))
                          }
                          className={`py-2.5 min-h-[40px] rounded-lg text-xs font-bold transition-all cursor-pointer ${
                            entry.status === 'Absent'
                              ? 'bg-rose-600 text-white shadow-sm'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          Absent
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-amber-600">Assign batch first</span>
                    )}

                    <input
                      type="text"
                      placeholder="Optional note..."
                      value={entry.remarks}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          [r.student_id]: { ...entry, remarks: e.target.value },
                        }))
                      }
                      className={inputClass}
                    />
                  </Card>
                );
              })}
            </div>

            {/* Desktop Daily Marking Table */}
            <Card className="hidden md:block overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="py-3.5 px-4">Student</th>
                      <th className="py-3.5 px-4">Batch</th>
                      <th className="py-3.5 px-4">Status ({date})</th>
                      <th className="py-3.5 px-4">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800 text-sm">
                    {roster.map((r) => {
                      const entry = draft[r.student_id] || { status: 'Present', remarks: '' };
                      return (
                        <tr key={r.student_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4">
                            <div className="font-bold text-slate-900 dark:text-white">{r.full_name}</div>
                            <div className="text-xs text-slate-500">{r.student_code}</div>
                          </td>
                          <td className="py-3 px-4">
                            <Badge variant={r.batch_id ? 'blue' : 'slate'}>{r.batch_name}</Badge>
                          </td>
                          <td className="py-3 px-4">
                            {r.batch_id ? (
                              <div className="inline-flex rounded-xl p-1 bg-slate-100 dark:bg-slate-800 gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraft((prev) => ({
                                      ...prev,
                                      [r.student_id]: { ...entry, status: 'Present' },
                                    }))
                                  }
                                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                    entry.status === 'Present'
                                      ? 'bg-emerald-600 text-white shadow-sm'
                                      : 'text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  Present
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraft((prev) => ({
                                      ...prev,
                                      [r.student_id]: { ...entry, status: 'Absent' },
                                    }))
                                  }
                                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                    entry.status === 'Absent'
                                      ? 'bg-rose-600 text-white shadow-sm'
                                      : 'text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  Absent
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs text-amber-600">Assign batch first</span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <input
                              type="text"
                              placeholder="Optional note..."
                              value={entry.remarks}
                              onChange={(e) =>
                                setDraft((prev) => ({
                                  ...prev,
                                  [r.student_id]: { ...entry, remarks: e.target.value },
                                }))
                              }
                              className={`${inputClass} py-1.5 text-xs`}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          </>
        )
      ) : (
        <div className="space-y-6">
          <Card className="p-5">
            <h3 className="font-display font-bold text-base mb-4 flex items-center gap-2">
              <CalendarCheck className="w-5 h-5 text-indigo-500" /> Monthly Attendance Summary ({month})
            </h3>
            {monthlyReport.length === 0 ? (
              <p className="text-sm text-slate-500">No students found.</p>
            ) : (
              <>
                <div className="md:hidden space-y-2.5">
                  {monthlyReport.map((row) => {
                    const pct = row.total_days > 0 ? Number(((row.present_days / row.total_days) * 100).toFixed(1)) : 0;
                    return (
                      <div key={row.student_id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-sm">{row.full_name}</div>
                            <div className="text-xs text-slate-500">{row.student_code} • {row.batch_name}</div>
                          </div>
                          <Badge variant={pct >= 75 ? 'green' : pct > 0 ? 'amber' : 'slate'}>
                            {row.total_days > 0 ? `${pct}%` : 'N/A'}
                          </Badge>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-xs text-center pt-1">
                          <div className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-semibold">
                            Present: {row.present_days || 0}
                          </div>
                          <div className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-semibold">
                            Absent: {row.absent_days || 0}
                          </div>
                          <div className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold">
                            Total: {row.total_days}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase text-slate-500">
                        <th className="py-3 px-3">Student</th>
                        <th className="py-3 px-3">Batch</th>
                        <th className="py-3 px-3">Present</th>
                        <th className="py-3 px-3">Absent</th>
                        <th className="py-3 px-3">Total Recorded</th>
                        <th className="py-3 px-3">Percentage</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                      {monthlyReport.map((row) => {
                        const pct = row.total_days > 0 ? Number(((row.present_days / row.total_days) * 100).toFixed(1)) : 0;
                        return (
                          <tr key={row.student_id}>
                            <td className="py-3 px-3">
                              <div className="font-bold">{row.full_name}</div>
                              <div className="text-xs text-slate-500">{row.student_code}</div>
                            </td>
                            <td className="py-3 px-3">{row.batch_name}</td>
                            <td className="py-3 px-3 font-semibold text-emerald-600">{row.present_days || 0}</td>
                            <td className="py-3 px-3 font-semibold text-rose-600">{row.absent_days || 0}</td>
                            <td className="py-3 px-3">{row.total_days}</td>
                            <td className="py-3 px-3">
                              <Badge variant={pct >= 75 ? 'green' : pct > 0 ? 'amber' : 'slate'}>
                                {row.total_days > 0 ? `${pct}%` : 'N/A'}
                              </Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>

          <Card className="p-5">
            <h3 className="font-display font-bold text-base mb-1 flex items-center gap-2">
              <CalendarDays className="w-5 h-5 text-purple-500" /> Attendance Log ({month}) — Click Status to Correct
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              Click any status pill below to flip Present/Absent if an earlier entry was recorded incorrectly.
            </p>
            {monthlyRecords.length === 0 ? (
              <p className="text-sm text-slate-500">No attendance entries recorded in {month}.</p>
            ) : (
              <div className="overflow-x-auto max-h-96 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase text-slate-500">
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Student</th>
                      <th className="py-2.5 px-3">Batch</th>
                      <th className="py-2.5 px-3">Status (Click to Edit)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                    {monthlyRecords.map((rec) => (
                      <tr key={rec.id}>
                        <td className="py-2.5 px-3 font-medium">{rec.attendance_date}</td>
                        <td className="py-2.5 px-3 font-semibold">{rec.full_name} ({rec.student_code})</td>
                        <td className="py-2.5 px-3">{rec.batch_name}</td>
                        <td className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => toggleHistoryRecord(rec)}
                            className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer transition-all ${
                              rec.status === 'Present'
                                ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200 dark:bg-emerald-950 dark:text-emerald-300'
                                : 'bg-rose-100 text-rose-700 hover:bg-rose-200 dark:bg-rose-950 dark:text-rose-300'
                            }`}
                          >
                            {rec.status} (Flip)
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
};
