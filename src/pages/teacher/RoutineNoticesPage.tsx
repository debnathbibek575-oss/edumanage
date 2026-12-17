import React, { useEffect, useState } from 'react';
import { CalendarDays, BellRing, Plus, Pencil, Trash2, Clock, MapPin } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  AlertBanner,
  Badge,
  Card,
  LoadingState,
  Modal,
  btnPrimary,
  btnSecondary,
  inputClass,
  labelClass,
} from '../../components/UI';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
const CATEGORIES = [
  'Exam Notification',
  'Class Cancellation',
  'Holiday Announcement',
  'Important Update',
  'Assignment Notification',
  'Fee Reminder',
] as const;

export const RoutineNoticesPage: React.FC = () => {
  const [routines, setRoutines] = useState<any[]>([]);
  const [notices, setNotices] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [batchFilter, setBatchFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Routine form
  const [routineOpen, setRoutineOpen] = useState(false);
  const [editingRoutine, setEditingRoutine] = useState<any>(null);
  const [rBatchId, setRBatchId] = useState('');
  const [dayOfWeek, setDayOfWeek] = useState('Monday');
  const [classDate, setClassDate] = useState('');
  const [startTime, setStartTime] = useState('16:00');
  const [endTime, setEndTime] = useState('17:30');
  const [rSubject, setRSubject] = useState('');
  const [instructorName, setInstructorName] = useState('');
  const [room, setRoom] = useState('Hall A');

  // Notice form
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [nBatchId, setNBatchId] = useState('');
  const [category, setCategory] = useState<string>('Important Update');
  const [priority, setPriority] = useState<'Normal' | 'Important' | 'Urgent'>('Important');
  const [nTitle, setNTitle] = useState('');
  const [nContent, setNContent] = useState('');

  const loadData = async () => {
    try {
      const qs = batchFilter ? `?batchId=${batchFilter}` : '';
      const [rRes, nRes, bRes] = await Promise.all([
        apiFetch<{ routines: any[] }>(`/api/teacher/routines${qs}`),
        apiFetch<{ notices: any[] }>('/api/teacher/notices'),
        apiFetch<{ batches: any[] }>('/api/teacher/batches'),
      ]);
      setRoutines(rRes.routines);
      setNotices(nRes.notices);
      setBatches(bRes.batches);
      if (!rBatchId && bRes.batches[0]) setRBatchId(String(bRes.batches[0].id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load routine & notices');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [batchFilter]);

  const openCreateRoutine = () => {
    setEditingRoutine(null);
    setRBatchId(batches[0] ? String(batches[0].id) : '');
    setDayOfWeek('Monday');
    setClassDate('');
    setStartTime('16:00');
    setEndTime('17:30');
    setRSubject('');
    setInstructorName('');
    setRoom('Room 101');
    setRoutineOpen(true);
  };

  const openEditRoutine = (r: any) => {
    setEditingRoutine(r);
    setRBatchId(String(r.batch_id));
    setDayOfWeek(r.day_of_week);
    setClassDate(r.class_date || '');
    setStartTime(r.start_time);
    setEndTime(r.end_time);
    setRSubject(r.subject);
    setInstructorName(r.instructor_name);
    setRoom(r.room || 'Room 101');
    setRoutineOpen(true);
  };

  const saveRoutine = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        batchId: Number(rBatchId),
        dayOfWeek,
        classDate,
        startTime,
        endTime,
        subject: rSubject,
        instructorName,
        room,
      };
      if (editingRoutine) {
        await apiFetch(`/api/teacher/routines/${editingRoutine.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        setSuccess('Updated class schedule.');
      } else {
        await apiFetch('/api/teacher/routines', { method: 'POST', body: JSON.stringify(payload) });
        setSuccess('Added class schedule.');
      }
      setRoutineOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save schedule');
    }
  };

  const deleteRoutine = async (id: number) => {
    try {
      await apiFetch(`/api/teacher/routines/${id}`, { method: 'DELETE' });
      setSuccess('Deleted schedule entry.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const saveNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/teacher/notices', {
        method: 'POST',
        body: JSON.stringify({
          batchId: nBatchId ? Number(nBatchId) : null,
          category,
          priority,
          title: nTitle,
          content: nContent,
        }),
      });
      setSuccess('Published announcement to notice board.');
      setNoticeOpen(false);
      setNTitle('');
      setNContent('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish notice');
    }
  };

  const deleteNotice = async (id: number) => {
    try {
      await apiFetch(`/api/teacher/notices/${id}`, { method: 'DELETE' });
      setSuccess('Deleted notice.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  if (loading) return <LoadingState message="Loading class routines and notices..." />;

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-extrabold text-slate-900 dark:text-white">
            Class Routine & Notice Board
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Organize weekly batch schedules and broadcast announcements to specific batches or the entire institute.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2">
          <button type="button" onClick={openCreateRoutine} disabled={batches.length === 0} className={btnSecondary}>
            <Plus className="w-4 h-4" /> Add Class Slot
          </button>
          <button type="button" onClick={() => setNoticeOpen(true)} className={btnPrimary}>
            <BellRing className="w-4 h-4" /> Publish Notice
          </button>
        </div>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      <div className="grid xl:grid-cols-12 gap-6">
        {/* Class Routine Section */}
        <div className="xl:col-span-7 space-y-4 min-w-0">
          <Card className="p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <h3 className="font-display font-bold text-base flex items-center gap-2">
                <CalendarDays className="w-5 h-5 text-indigo-500" /> Weekly Class Timetable
              </h3>
              <select
                value={batchFilter}
                onChange={(e) => setBatchFilter(e.target.value)}
                className={`${inputClass} sm:w-56 py-1.5 text-xs`}
              >
                <option value="">All Batches</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            {routines.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">No class routines scheduled yet.</p>
            ) : (
              <div className="space-y-3">
                {routines.map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="purple">{r.day_of_week}</Badge>
                        <Badge variant="blue">{r.batch_name}</Badge>
                        {r.class_date && <Badge variant="slate">{r.class_date}</Badge>}
                      </div>
                      <div className="font-bold text-slate-900 dark:text-white text-sm mt-1">
                        {r.subject} <span className="font-normal text-xs text-slate-500">• {r.instructor_name}</span>
                      </div>
                      <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" /> {r.start_time} – {r.end_time}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5" /> {r.room}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 self-end sm:self-center">
                      <button
                        type="button"
                        onClick={() => openEditRoutine(r)}
                        className="p-2 rounded-lg text-slate-500 hover:text-indigo-600 cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteRoutine(r.id)}
                        className="p-2 rounded-lg text-slate-500 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* Notice Board Section */}
        <div className="xl:col-span-5 space-y-4 min-w-0">
          <Card className="p-5">
            <h3 className="font-display font-bold text-base flex items-center gap-2 mb-4">
              <BellRing className="w-5 h-5 text-rose-500" /> Institute Notice Board
            </h3>
            {notices.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">No announcements published yet.</p>
            ) : (
              <div className="space-y-3">
                {notices.map((n) => (
                  <div
                    key={n.id}
                    className={`p-4 rounded-xl border ${
                      n.priority === 'Urgent'
                        ? 'bg-rose-50/70 border-rose-200 dark:bg-rose-950/30 dark:border-rose-900'
                        : n.priority === 'Important'
                        ? 'bg-amber-50/70 border-amber-200 dark:bg-amber-950/30 dark:border-amber-900'
                        : 'bg-slate-50 border-slate-200 dark:bg-slate-800/50 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant={n.priority === 'Urgent' ? 'red' : n.priority === 'Important' ? 'amber' : 'blue'}>
                          {n.priority}
                        </Badge>
                        <Badge variant="purple">{n.category}</Badge>
                        <Badge variant="slate">{n.batch_name}</Badge>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteNotice(n.id)}
                        className="p-1 rounded text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <h4 className="mt-2 font-display font-bold text-sm text-slate-900 dark:text-white">{n.title}</h4>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{n.content}</p>
                    <div className="mt-2 text-[10px] text-slate-400">Published: {n.published_at}</div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* Routine Modal */}
      <Modal
        open={routineOpen}
        onClose={() => setRoutineOpen(false)}
        title={editingRoutine ? 'Edit Class Schedule' : 'Add Weekly Class Slot'}
      >
        <form onSubmit={saveRoutine} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Batch</label>
              <select required value={rBatchId} onChange={(e) => setRBatchId(e.target.value)} className={inputClass}>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Day of Week</label>
              <select value={dayOfWeek} onChange={(e) => setDayOfWeek(e.target.value)} className={inputClass}>
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className={labelClass}>Start Time</label>
              <input type="time" required value={startTime} onChange={(e) => setStartTime(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>End Time</label>
              <input type="time" required value={endTime} onChange={(e) => setEndTime(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Specific Date (Opt.)</label>
              <input type="date" value={classDate} onChange={(e) => setClassDate(e.target.value)} className={inputClass} />
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className={labelClass}>Subject</label>
              <input type="text" required value={rSubject} onChange={(e) => setRSubject(e.target.value)} className={inputClass} placeholder="Physics" />
            </div>
            <div>
              <label className={labelClass}>Instructor</label>
              <input type="text" required value={instructorName} onChange={(e) => setInstructorName(e.target.value)} className={inputClass} placeholder="Dr. Sharma" />
            </div>
            <div>
              <label className={labelClass}>Room / Hall</label>
              <input type="text" value={room} onChange={(e) => setRoom(e.target.value)} className={inputClass} />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRoutineOpen(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" className={btnPrimary}>Save Schedule</button>
          </div>
        </form>
      </Modal>

      {/* Notice Modal */}
      <Modal open={noticeOpen} onClose={() => setNoticeOpen(false)} title="Publish Announcement">
        <form onSubmit={saveNotice} className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className={labelClass}>Target Batch</label>
              <select value={nBatchId} onChange={(e) => setNBatchId(e.target.value)} className={inputClass}>
                <option value="">All Batches</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Category</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Priority</label>
              <select value={priority} onChange={(e) => setPriority(e.target.value as any)} className={inputClass}>
                <option value="Normal">Normal</option>
                <option value="Important">Important</option>
                <option value="Urgent">Urgent</option>
              </select>
            </div>
          </div>

          <div>
            <label className={labelClass}>Notice Title</label>
            <input type="text" required value={nTitle} onChange={(e) => setNTitle(e.target.value)} className={inputClass} placeholder="e.g. Physics Unit Test Rescheduled" />
          </div>

          <div>
            <label className={labelClass}>Announcement Details</label>
            <textarea rows={4} required value={nContent} onChange={(e) => setNContent(e.target.value)} className={inputClass} />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setNoticeOpen(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" className={btnPrimary}>Publish Notice</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
