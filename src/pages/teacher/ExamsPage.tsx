import React, { useEffect, useState } from 'react';
import { FileSpreadsheet, Plus, Pencil, Trash2, ClipboardEdit, Save } from 'lucide-react';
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

interface Batch {
  id: number;
  name: string;
  batch_code: string;
}

interface TestItem {
  id: number;
  batch_id: number;
  batch_name: string;
  batch_code: string;
  name: string;
  subject: string;
  test_date: string;
  max_marks: number;
  description: string;
  graded_count: number;
  batch_student_count: number;
  avg_marks: number | null;
  avg_percentage: number | null;
}

interface MarkEntry {
  student_id: number;
  student_code: string;
  full_name: string;
  marks_obtained: number | null;
  remarks: string | null;
  rank_position: number | null;
  is_tied: number | null;
}

export const ExamsPage: React.FC = () => {
  const [tests, setTests] = useState<TestItem[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchFilter, setBatchFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TestItem | null>(null);
  const [batchId, setBatchId] = useState('');
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [testDate, setTestDate] = useState(new Date().toISOString().slice(0, 10));
  const [maxMarks, setMaxMarks] = useState('100');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const [marksModalTest, setMarksModalTest] = useState<TestItem | null>(null);
  const [markEntries, setMarkEntries] = useState<MarkEntry[]>([]);
  const [markDraft, setMarkDraft] = useState<Record<number, { marks: string; remarks: string }>>({});
  const [savingMarks, setSavingMarks] = useState(false);

  const loadTests = async () => {
    try {
      const qs = batchFilter ? `?batchId=${batchFilter}` : '';
      const [tRes, bRes] = await Promise.all([
        apiFetch<{ tests: TestItem[] }>(`/api/teacher/tests${qs}`),
        apiFetch<{ batches: Batch[] }>('/api/teacher/batches'),
      ]);
      setTests(tRes.tests);
      setBatches(bRes.batches);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tests');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTests();
  }, [batchFilter]);

  const openCreate = () => {
    setEditing(null);
    setBatchId(batches[0] ? String(batches[0].id) : '');
    setName('');
    setSubject('');
    setTestDate(new Date().toISOString().slice(0, 10));
    setMaxMarks('100');
    setDescription('');
    setFormOpen(true);
  };

  const openEdit = (t: TestItem) => {
    setEditing(t);
    setBatchId(String(t.batch_id));
    setName(t.name);
    setSubject(t.subject);
    setTestDate(t.test_date);
    setMaxMarks(String(t.max_marks));
    setDescription(t.description || '');
    setFormOpen(true);
  };

  const handleSaveTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        batchId: Number(batchId),
        name,
        subject,
        testDate,
        maxMarks: Number(maxMarks),
        description,
      };
      if (editing) {
        await apiFetch(`/api/teacher/tests/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setSuccess(`Updated test "${name}".`);
      } else {
        await apiFetch('/api/teacher/tests', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSuccess(`Created test "${name}".`);
      }
      setFormOpen(false);
      await loadTests();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save test');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTest = async (t: TestItem) => {
    if (!window.confirm(`Delete "${t.name}"? All recorded marks and rank snapshots for this test will be removed.`)) {
      return;
    }
    try {
      await apiFetch(`/api/teacher/tests/${t.id}`, { method: 'DELETE' });
      setSuccess(`Deleted test "${t.name}".`);
      await loadTests();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete test');
    }
  };

  const openMarksModal = async (t: TestItem) => {
    try {
      const res = await apiFetch<{ students: MarkEntry[] }>(`/api/teacher/tests/${t.id}/marks`);
      setMarksModalTest(t);
      setMarkEntries(res.students);
      const next: Record<number, { marks: string; remarks: string }> = {};
      for (const s of res.students) {
        next[s.student_id] = {
          marks: s.marks_obtained !== null ? String(s.marks_obtained) : '',
          remarks: s.remarks || '',
        };
      }
      setMarkDraft(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load test roster');
    }
  };

  const handleSaveMarks = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!marksModalTest) return;
    setSavingMarks(true);
    setError('');
    try {
      const entries = markEntries
        .filter((s) => markDraft[s.student_id]?.marks !== '')
        .map((s) => ({
          studentId: s.student_id,
          marksObtained: Number(markDraft[s.student_id].marks),
          remarks: markDraft[s.student_id]?.remarks || '',
        }));

      await apiFetch(`/api/teacher/tests/${marksModalTest.id}/marks`, {
        method: 'POST',
        body: JSON.stringify({ entries }),
      });
      setSuccess(`Saved marks & recalculated rankings for "${marksModalTest.name}".`);
      setMarksModalTest(null);
      await loadTests();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save marks');
    } finally {
      setSavingMarks(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-extrabold text-slate-900 dark:text-white">Tests & Examinations</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Schedule batch examinations, enter/update marks, and automatically compute percentages, averages, and rankings.
          </p>
        </div>
        <button type="button" onClick={openCreate} disabled={batches.length === 0} className={`${btnPrimary} w-full sm:w-auto`}>
          <Plus className="w-4 h-4" /> Create Test
        </button>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      <Card className="p-4 flex flex-col sm:flex-row gap-3 items-center justify-between">
        <select value={batchFilter} onChange={(e) => setBatchFilter(e.target.value)} className={`${inputClass} sm:w-64`}>
          <option value="">All Batches</option>
          {batches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name} ({b.batch_code})
            </option>
          ))}
        </select>
        <div className="text-xs text-slate-500 dark:text-slate-400">
          Showing <strong>{tests.length}</strong> examination(s)
        </div>
      </Card>

      {loading ? (
        <LoadingState message="Loading examinations..." />
      ) : tests.length === 0 ? (
        <EmptyState
          icon={<FileSpreadsheet className="w-7 h-7" />}
          title="No Examinations Yet"
          description="Create a test for any batch to start grading students and generating rankings."
        />
      ) : (
        <div className="grid md:grid-cols-2 gap-5">
          {tests.map((t) => {
            const isUpcoming = t.test_date >= new Date().toISOString().slice(0, 10) && t.graded_count === 0;
            return (
              <Card key={t.id} className="p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="blue">{t.batch_name}</Badge>
                      <Badge variant={isUpcoming ? 'purple' : 'green'}>
                        {isUpcoming ? 'Upcoming' : `${t.graded_count}/${t.batch_student_count} Graded`}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(t)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTest(t)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <h3 className="mt-3 text-lg font-display font-bold text-slate-900 dark:text-white">{t.name}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Subject: <strong>{t.subject}</strong> • Date: <strong>{t.test_date}</strong> • Max Marks: <strong>{t.max_marks}</strong>
                  </p>
                  {t.description && <p className="text-xs text-slate-600 dark:text-slate-300 mt-2">{t.description}</p>}
                </div>

                <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs">
                    <span className="text-slate-500">Batch Average: </span>
                    <strong className="text-indigo-600 dark:text-indigo-400">
                      {t.avg_marks !== null ? `${t.avg_marks}/${t.max_marks} (${t.avg_percentage}%)` : 'Not graded'}
                    </strong>
                  </div>
                  <button type="button" onClick={() => openMarksModal(t)} className={`${btnPrimary} w-full sm:w-auto`}>
                    <ClipboardEdit className="w-4 h-4" /> Enter / View Marks
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create/Edit Test Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Edit Examination' : 'Schedule New Examination'}
      >
        <form onSubmit={handleSaveTest} className="space-y-4">
          <div>
            <label className={labelClass}>Target Batch</label>
            <select required value={batchId} onChange={(e) => setBatchId(e.target.value)} className={inputClass}>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.batch_code})
                </option>
              ))}
            </select>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Test Name</label>
              <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="e.g. Organic Chemistry Unit Test" />
            </div>
            <div>
              <label className={labelClass}>Subject</label>
              <input type="text" required value={subject} onChange={(e) => setSubject(e.target.value)} className={inputClass} placeholder="e.g. Chemistry" />
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Exam Date</label>
              <input type="date" required value={testDate} onChange={(e) => setTestDate(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Maximum Marks</label>
              <input type="number" min="1" step="0.5" required value={maxMarks} onChange={(e) => setMaxMarks(e.target.value)} className={inputClass} />
            </div>
          </div>
          <div>
            <label className={labelClass}>Syllabus / Description</label>
            <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFormOpen(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Saving...' : editing ? 'Update Test' : 'Create Test'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Enter Marks Modal */}
      <Modal
        open={Boolean(marksModalTest)}
        onClose={() => setMarksModalTest(null)}
        title={marksModalTest ? `Marks Entry — ${marksModalTest.name}` : ''}
        subtitle={marksModalTest ? `${marksModalTest.batch_name} • Max Marks: ${marksModalTest.max_marks}` : ''}
        maxWidth="max-w-3xl"
      >
        {marksModalTest && (
          <form onSubmit={handleSaveMarks} className="space-y-4">
            {markEntries.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">No students assigned to this batch yet.</p>
            ) : (
              <>
                {/* Mobile Marks Entry Cards */}
                <div className="sm:hidden space-y-3">
                  {markEntries.map((s) => {
                    const d = markDraft[s.student_id] || { marks: '', remarks: '' };
                    const pct =
                      d.marks !== '' && marksModalTest.max_marks > 0
                        ? ((Number(d.marks) / marksModalTest.max_marks) * 100).toFixed(1)
                        : '—';
                    return (
                      <div key={s.student_id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="font-bold text-sm">{s.full_name}</div>
                            <div className="text-xs text-slate-500">{s.student_code}</div>
                          </div>
                          <Badge variant="purple">{pct === '—' ? '—' : `${pct}%`}</Badge>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="number"
                            min="0"
                            max={marksModalTest.max_marks}
                            step="0.5"
                            placeholder={`Marks /${marksModalTest.max_marks}`}
                            value={d.marks}
                            onChange={(e) =>
                              setMarkDraft((prev) => ({
                                ...prev,
                                [s.student_id]: { ...d, marks: e.target.value },
                              }))
                            }
                            className={inputClass}
                          />
                          <input
                            type="text"
                            placeholder="Remarks..."
                            value={d.remarks}
                            onChange={(e) =>
                              setMarkDraft((prev) => ({
                                ...prev,
                                [s.student_id]: { ...d, remarks: e.target.value },
                              }))
                            }
                            className={inputClass}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Marks Table */}
                <div className="hidden sm:block overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-[11px] font-bold uppercase text-slate-500">
                        <th className="py-3 px-3">Student</th>
                        <th className="py-3 px-3 w-32">Marks (/{marksModalTest.max_marks})</th>
                        <th className="py-3 px-3 w-20">%</th>
                        <th className="py-3 px-3">Remarks</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {markEntries.map((s) => {
                        const d = markDraft[s.student_id] || { marks: '', remarks: '' };
                        const pct =
                          d.marks !== '' && marksModalTest.max_marks > 0
                            ? ((Number(d.marks) / marksModalTest.max_marks) * 100).toFixed(1)
                            : '—';
                        return (
                          <tr key={s.student_id}>
                            <td className="py-2.5 px-3">
                              <div className="font-bold">{s.full_name}</div>
                              <div className="text-xs text-slate-500">{s.student_code}</div>
                            </td>
                            <td className="py-2.5 px-3">
                              <input
                                type="number"
                                min="0"
                                max={marksModalTest.max_marks}
                                step="0.5"
                                placeholder="Score"
                                value={d.marks}
                                onChange={(e) =>
                                  setMarkDraft((prev) => ({
                                    ...prev,
                                    [s.student_id]: { ...d, marks: e.target.value },
                                  }))
                                }
                                className={`${inputClass} py-1.5`}
                              />
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-indigo-600 dark:text-indigo-400">
                              {pct === '—' ? '—' : `${pct}%`}
                            </td>
                            <td className="py-2.5 px-3">
                              <input
                                type="text"
                                placeholder="Feedback..."
                                value={d.remarks}
                                onChange={(e) =>
                                  setMarkDraft((prev) => ({
                                    ...prev,
                                    [s.student_id]: { ...d, remarks: e.target.value },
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
              </>
            )}
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button type="button" onClick={() => setMarksModalTest(null)} className={`${btnSecondary} w-full sm:w-auto`}>Cancel</button>
              <button type="submit" disabled={savingMarks || markEntries.length === 0} className={`${btnPrimary} w-full sm:w-auto`}>
                <Save className="w-4 h-4" /> {savingMarks ? 'Saving...' : 'Save Marks & Update Ranks'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
