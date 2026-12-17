import React, { useEffect, useState } from 'react';
import { TrendingUp, Plus, Trash2, Star, CheckCircle2 } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { apiFetch } from '../../lib/api';
import {
  AlertBanner,
  Badge,
  Card,
  EmptyState,
  LoadingState,
  Modal,
  btnPrimary,
  btnSecondary,
  inputClass,
  labelClass,
} from '../../components/UI';

interface PerfRecord {
  id: number;
  student_id: number;
  student_code: string;
  full_name: string;
  batch_name: string;
  record_date: string;
  homework_status: 'Completed' | 'Partial' | 'Not Done';
  participation_score: number;
  performance_score: number;
  comments: string;
}

interface StudentOpt {
  id: number;
  student_id: string;
  full_name: string;
  batch_name: string;
}

export const PerformancePage: React.FC = () => {
  const [records, setRecords] = useState<PerfRecord[]>([]);
  const [students, setStudents] = useState<StudentOpt[]>([]);
  const [studentFilter, setStudentFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [studentId, setStudentId] = useState('');
  const [recordDate, setRecordDate] = useState(new Date().toISOString().slice(0, 10));
  const [homeworkStatus, setHomeworkStatus] = useState<'Completed' | 'Partial' | 'Not Done'>('Completed');
  const [participationScore, setParticipationScore] = useState('5');
  const [performanceScore, setPerformanceScore] = useState('9');
  const [comments, setComments] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    try {
      const qs = studentFilter ? `?studentId=${studentFilter}` : '';
      const [pRes, sRes] = await Promise.all([
        apiFetch<{ records: PerfRecord[] }>(`/api/teacher/performance${qs}`),
        apiFetch<{ students: StudentOpt[] }>('/api/teacher/students'),
      ]);
      setRecords(pRes.records);
      setStudents(sRes.students);
      if (!studentId && sRes.students[0]) setStudentId(String(sRes.students[0].id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load daily performance');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [studentFilter]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await apiFetch('/api/teacher/performance', {
        method: 'POST',
        body: JSON.stringify({
          studentId: Number(studentId),
          recordDate,
          homeworkStatus,
          participationScore: Number(participationScore),
          performanceScore: Number(performanceScore),
          comments,
        }),
      });
      setSuccess('Added daily performance record and teacher feedback.');
      setFormOpen(false);
      setComments('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save record');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/teacher/performance/${id}`, { method: 'DELETE' });
      setSuccess('Removed performance record.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const chartData = [...records]
    .reverse()
    .slice(-15)
    .map((r) => ({
      date: r.record_date,
      score: r.performance_score,
      participation: r.participation_score * 2,
      student: r.full_name,
    }));

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-extrabold text-slate-900 dark:text-white">
            Daily Student Performance
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Track daily homework completion, classroom participation, personal teacher comments, and improvement graphs.
          </p>
        </div>
        <button type="button" onClick={() => setFormOpen(true)} disabled={students.length === 0} className={`${btnPrimary} w-full sm:w-auto`}>
          <Plus className="w-4 h-4" /> Log Daily Performance
        </button>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      <Card className="p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
        <select value={studentFilter} onChange={(e) => setStudentFilter(e.target.value)} className={`${inputClass} sm:w-72`}>
          <option value="">All Students (Institute-wide)</option>
          {students.map((s) => (
            <option key={s.id} value={s.id}>
              {s.full_name} ({s.student_id})
            </option>
          ))}
        </select>
        <div className="text-xs text-slate-500 dark:text-slate-400">
          {studentFilter ? 'Showing individual improvement graph & feedback log' : 'Select a student to inspect individual growth'}
        </div>
      </Card>

      {chartData.length > 0 && (
        <Card className="p-5">
          <h3 className="font-display font-bold text-slate-900 dark:text-white mb-1">
            Performance & Participation Improvement Trend
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Daily Performance Score (out of 10) vs Scaled Classroom Participation (out of 10)
          </p>
          <div className="h-56 sm:h-60 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 5, right: 8, left: -18, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} stroke="#64748b" />
                <YAxis domain={[0, 10]} tick={{ fontSize: 12 }} stroke="#64748b" />
                <Tooltip
                  contentStyle={{
                    borderRadius: '12px',
                    border: 'none',
                    backgroundColor: 'rgba(15,23,42,0.92)',
                    color: '#fff',
                  }}
                />
                <Line type="monotone" dataKey="score" name="Daily Score (/10)" stroke="#6366f1" strokeWidth={3} dot={{ r: 4 }} />
                <Line type="monotone" dataKey="participation" name="Participation (x2)" stroke="#10b981" strokeWidth={2.5} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}

      {loading ? (
        <LoadingState message="Loading daily performance..." />
      ) : records.length === 0 ? (
        <EmptyState
          icon={<TrendingUp className="w-7 h-7" />}
          title="No Daily Performance Records Yet"
          description="Log classroom participation, homework completion, and personal comments for your students."
        />
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {records.map((r) => (
            <Card key={r.id} className="p-5 flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="font-display font-bold text-slate-900 dark:text-white">
                      {r.full_name} <span className="text-xs font-normal text-slate-500">({r.student_code})</span>
                    </h4>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {r.batch_name} • {r.record_date}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(r.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                    title="Delete record"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 mt-3">
                  <Badge
                    variant={
                      r.homework_status === 'Completed' ? 'green' : r.homework_status === 'Partial' ? 'amber' : 'red'
                    }
                  >
                    <CheckCircle2 className="w-3 h-3" /> Homework: {r.homework_status}
                  </Badge>
                  <Badge variant="purple">
                    <Star className="w-3 h-3" /> Participation: {r.participation_score}/5
                  </Badge>
                  <Badge variant="blue">Score: {r.performance_score}/10</Badge>
                </div>

                {r.comments && (
                  <p className="mt-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    "{r.comments}"
                  </p>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={formOpen} onClose={() => setFormOpen(false)} title="Log Daily Performance & Feedback">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Student</label>
              <select required value={studentId} onChange={(e) => setStudentId(e.target.value)} className={inputClass}>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.student_id})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Date</label>
              <input type="date" required value={recordDate} onChange={(e) => setRecordDate(e.target.value)} className={inputClass} />
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className={labelClass}>Homework</label>
              <select
                value={homeworkStatus}
                onChange={(e) => setHomeworkStatus(e.target.value as 'Completed' | 'Partial' | 'Not Done')}
                className={inputClass}
              >
                <option value="Completed">Completed</option>
                <option value="Partial">Partial</option>
                <option value="Not Done">Not Done</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>Participation (1-5)</label>
              <input
                type="number"
                min="1"
                max="5"
                required
                value={participationScore}
                onChange={(e) => setParticipationScore(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Daily Score (1-10)</label>
              <input
                type="number"
                min="1"
                max="10"
                required
                value={performanceScore}
                onChange={(e) => setPerformanceScore(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label className={labelClass}>Personal Teacher Comments & Feedback</label>
            <textarea
              rows={3}
              required
              placeholder="Write constructive feedback visible to the student..."
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              className={inputClass}
            />
          </div>

          <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
            <button type="button" onClick={() => setFormOpen(false)} className={`${btnSecondary} w-full sm:w-auto`}>Cancel</button>
            <button type="submit" disabled={saving} className={`${btnPrimary} w-full sm:w-auto`}>
              {saving ? 'Saving...' : 'Save Performance Entry'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
