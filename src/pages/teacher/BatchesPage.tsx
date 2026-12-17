import React, { useEffect, useState } from 'react';
import { Layers, Plus, Pencil, Trash2, Users, UserPlus, UserMinus, Clock, BookOpen } from 'lucide-react';
import { apiFetch, formatCurrency } from '../../lib/api';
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

interface Batch {
  id: number;
  batch_code: string;
  name: string;
  subjects: string;
  schedule_summary: string;
  monthly_fee: number;
  description: string;
  student_count: number;
  avg_attendance: number | null;
  avg_performance: number | null;
}

interface StudentRow {
  id: number;
  student_id: string;
  full_name: string;
  batch_id: number | null;
  batch_name: string;
}

export const BatchesPage: React.FC = () => {
  const [batches, setBatches] = useState<Batch[]>([]);
  const [allStudents, setAllStudents] = useState<StudentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Batch | null>(null);
  const [batchCode, setBatchCode] = useState('');
  const [name, setName] = useState('');
  const [subjects, setSubjects] = useState('');
  const [scheduleSummary, setScheduleSummary] = useState('');
  const [monthlyFee, setMonthlyFee] = useState('2500');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const [rosterBatch, setRosterBatch] = useState<Batch | null>(null);
  const [studentToAdd, setStudentToAdd] = useState('');

  const loadData = async () => {
    try {
      const [bRes, sRes] = await Promise.all([
        apiFetch<{ batches: Batch[] }>('/api/teacher/batches'),
        apiFetch<{ students: StudentRow[] }>('/api/teacher/students'),
      ]);
      setBatches(bRes.batches);
      setAllStudents(sRes.students);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load batches');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setBatchCode('');
    setName('');
    setSubjects('');
    setScheduleSummary('');
    setMonthlyFee('2500');
    setDescription('');
    setFormOpen(true);
  };

  const openEdit = (b: Batch) => {
    setEditing(b);
    setBatchCode(b.batch_code);
    setName(b.name);
    setSubjects(b.subjects);
    setScheduleSummary(b.schedule_summary);
    setMonthlyFee(String(b.monthly_fee));
    setDescription(b.description || '');
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        batchCode: batchCode.trim() || undefined,
        name,
        subjects,
        scheduleSummary,
        monthlyFee: Number(monthlyFee || 0),
        description,
      };
      if (editing) {
        await apiFetch(`/api/teacher/batches/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setSuccess(`Updated batch "${name}".`);
      } else {
        await apiFetch('/api/teacher/batches', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSuccess(`Created new batch "${name}".`);
      }
      setFormOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (b: Batch) => {
    if (!window.confirm(`Delete batch "${b.name}" (${b.batch_code})? Students in this batch will become unassigned.`)) {
      return;
    }
    try {
      await apiFetch(`/api/teacher/batches/${b.id}`, { method: 'DELETE' });
      setSuccess(`Deleted batch "${b.name}".`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleBatchStudent = async (batchId: number, studentId: number, action: 'add' | 'remove') => {
    try {
      await apiFetch(`/api/teacher/batches/${batchId}/students`, {
        method: 'POST',
        body: JSON.stringify({ studentId, action }),
      });
      setStudentToAdd('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update batch roster');
    }
  };

  if (loading) return <LoadingState message="Loading batches..." />;

  const rosterMembers = rosterBatch ? allStudents.filter((s) => s.batch_id === rosterBatch.id) : [];
  const availableToAdd = rosterBatch ? allStudents.filter((s) => s.batch_id !== rosterBatch.id) : [];

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-extrabold text-slate-900 dark:text-white">Batch Management</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Create unlimited batches, assign subjects & schedules, and manage batch-wise student rosters.
          </p>
        </div>
        <button type="button" onClick={openCreate} className={`${btnPrimary} w-full sm:w-auto`}>
          <Plus className="w-4 h-4" /> Create New Batch
        </button>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      {batches.length === 0 ? (
        <EmptyState
          icon={<Layers className="w-7 h-7" />}
          title="No Batches Created Yet"
          description="Create your first coaching batch to organize students, schedules, tests, and rankings."
          action={
            <button type="button" onClick={openCreate} className={btnPrimary}>
              <Plus className="w-4 h-4" /> Create First Batch
            </button>
          }
        />
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5">
          {batches.map((b) => (
            <Card key={b.id} className="p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <Badge variant="purple">{b.batch_code}</Badge>
                    <h3 className="mt-2 text-lg font-display font-bold text-slate-900 dark:text-white">{b.name}</h3>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(b)}
                      className="p-2 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors cursor-pointer"
                      title="Edit batch"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(b)}
                      className="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
                      title="Delete batch"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {b.description && (
                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">{b.description}</p>
                )}

                <div className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                  <div className="flex items-center gap-2">
                    <BookOpen className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <span className="truncate font-medium">{b.subjects}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                    <span className="truncate">{b.schedule_summary || 'Schedule flexible'}</span>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-3">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="p-2 rounded-xl bg-blue-50/70 dark:bg-blue-950/40">
                    <div className="text-sm font-bold text-blue-700 dark:text-blue-300">{b.student_count}</div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold">Students</div>
                  </div>
                  <div className="p-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40">
                    <div className="text-sm font-bold text-emerald-700 dark:text-emerald-300">
                      {b.avg_attendance !== null ? `${b.avg_attendance}%` : '—'}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold">Attendance</div>
                  </div>
                  <div className="p-2 rounded-xl bg-purple-50/70 dark:bg-purple-950/40">
                    <div className="text-sm font-bold text-purple-700 dark:text-purple-300">
                      {b.avg_performance !== null ? `${b.avg_performance}%` : '—'}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold">Avg Score</div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Fee: <strong className="text-slate-900 dark:text-white">{formatCurrency(b.monthly_fee)}/mo</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setRosterBatch(b)}
                    className={`${btnSecondary} py-2 px-3 text-xs min-h-[38px]`}
                  >
                    <Users className="w-3.5 h-3.5 text-indigo-500" /> Manage Students
                  </button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create / Edit Batch Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit Batch (${editing.batch_code})` : 'Create New Batch'}
        subtitle="Configure batch code, subjects, class schedule, and monthly tuition"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Batch Name</label>
              <input
                type="text"
                required
                placeholder="e.g. JEE Zenith 2027"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Unique Batch ID (Optional)</label>
              <input
                type="text"
                placeholder="Auto-generated if blank"
                value={batchCode}
                onChange={(e) => setBatchCode(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Subjects</label>
              <input
                type="text"
                required
                placeholder="Physics, Math, Chemistry"
                value={subjects}
                onChange={(e) => setSubjects(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Default Monthly Fee (₹)</label>
              <input
                type="number"
                min="0"
                required
                value={monthlyFee}
                onChange={(e) => setMonthlyFee(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label className={labelClass}>Class Schedule Summary</label>
            <input
              type="text"
              placeholder="e.g. Mon, Wed, Fri • 4:00 PM - 6:00 PM"
              value={scheduleSummary}
              onChange={(e) => setScheduleSummary(e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label className={labelClass}>Description</label>
            <textarea
              rows={2}
              placeholder="Batch curriculum focus or target exam..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={inputClass}
            />
          </div>

          <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFormOpen(false)} className={`${btnSecondary} w-full sm:w-auto`}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={`${btnPrimary} w-full sm:w-auto`}>
              {saving ? 'Saving...' : editing ? 'Update Batch' : 'Create Batch'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Manage Batch Students Modal */}
      <Modal
        open={Boolean(rosterBatch)}
        onClose={() => setRosterBatch(null)}
        title={rosterBatch ? `${rosterBatch.name} — Student Roster` : ''}
        subtitle={rosterBatch ? `${rosterBatch.batch_code} • ${rosterMembers.length} enrolled student(s)` : ''}
        maxWidth="max-w-2xl"
      >
        {rosterBatch && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={studentToAdd}
                onChange={(e) => setStudentToAdd(e.target.value)}
                className={inputClass}
              >
                <option value="">Select a student to add/move to this batch...</option>
                {availableToAdd.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.student_id}) — Current: {s.batch_name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!studentToAdd}
                onClick={() => handleBatchStudent(rosterBatch.id, Number(studentToAdd), 'add')}
                className={`${btnPrimary} shrink-0`}
              >
                <UserPlus className="w-4 h-4" /> Add to Batch
              </button>
            </div>

            {rosterMembers.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">
                No students currently assigned to this batch.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {rosterMembers.map((s) => (
                  <div key={s.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 bg-white dark:bg-slate-900">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-slate-900 dark:text-white truncate">{s.full_name}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{s.student_id}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleBatchStudent(rosterBatch.id, s.id, 'remove')}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer self-start sm:self-center"
                    >
                      <UserMinus className="w-3.5 h-3.5" /> Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
