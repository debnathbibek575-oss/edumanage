import React, { useEffect, useState } from 'react';
import {
  Users,
  Search,
  Plus,
  Pencil,
  Trash2,
  Eye,
  FileDown,
  Phone,
  ShieldAlert,
  CheckCircle2,
} from 'lucide-react';
import { apiFetch, downloadFile, formatCurrency } from '../../lib/api';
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

interface BatchOption {
  id: number;
  name: string;
  batch_code: string;
  monthly_fee: number;
}

interface Student {
  id: number;
  student_id: string;
  full_name: string;
  phone: string;
  guardian_phone: string;
  guardian_whatsapp_consent: number;
  batch_id: number | null;
  batch_name: string;
  batch_code: string;
  admission_date: string;
  total_course_fee: number;
  monthly_fee: number;
  fee_due_day: number;
  attendance_pct: number | null;
}

export const StudentsPage: React.FC = () => {
  const [students, setStudents] = useState<Student[]>([]);
  const [batches, setBatches] = useState<BatchOption[]>([]);
  const [search, setSearch] = useState('');
  const [batchFilter, setBatchFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Student | null>(null);
  const [fullName, setFullName] = useState('');
  const [studentCode, setStudentCode] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [consent, setConsent] = useState(true);
  const [batchId, setBatchId] = useState('');
  const [admissionDate, setAdmissionDate] = useState(new Date().toISOString().slice(0, 10));
  const [totalCourseFee, setTotalCourseFee] = useState('36000');
  const [monthlyFee, setMonthlyFee] = useState('3000');
  const [feeDueDay, setFeeDueDay] = useState('10');
  const [saving, setSaving] = useState(false);

  const [profileData, setProfileData] = useState<any>(null);
  const [profileOpen, setProfileOpen] = useState(false);

  const loadStudents = async () => {
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (batchFilter) qs.set('batchId', batchFilter);
      const [sRes, bRes] = await Promise.all([
        apiFetch<{ students: Student[] }>(`/api/teacher/students?${qs.toString()}`),
        apiFetch<{ batches: BatchOption[] }>('/api/teacher/batches'),
      ]);
      setStudents(sRes.students);
      setBatches(bRes.batches);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load students');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStudents();
  }, [batchFilter]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadStudents();
  };

  const openCreate = () => {
    setEditing(null);
    setFullName('');
    setStudentCode('');
    setPassword('');
    setPhone('');
    setGuardianPhone('');
    setConsent(true);
    const defaultBatch = batches[0];
    setBatchId(defaultBatch ? String(defaultBatch.id) : '');
    setAdmissionDate(new Date().toISOString().slice(0, 10));
    const mf = defaultBatch?.monthly_fee || 3000;
    setMonthlyFee(String(mf));
    setTotalCourseFee(String(mf * 12));
    setFeeDueDay('10');
    setFormOpen(true);
  };

  const openEdit = (s: Student) => {
    setEditing(s);
    setFullName(s.full_name);
    setStudentCode(s.student_id);
    setPassword('');
    setPhone(s.phone);
    setGuardianPhone(s.guardian_phone);
    setConsent(s.guardian_whatsapp_consent === 1);
    setBatchId(s.batch_id ? String(s.batch_id) : '');
    setAdmissionDate(s.admission_date);
    setTotalCourseFee(String(s.total_course_fee));
    setMonthlyFee(String(s.monthly_fee));
    setFeeDueDay(String(s.fee_due_day));
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        fullName,
        studentCode: studentCode.trim() || undefined,
        password,
        phone,
        guardianPhone,
        guardianWhatsappConsent: consent,
        batchId: batchId ? Number(batchId) : null,
        admissionDate,
        totalCourseFee: Number(totalCourseFee || 0),
        monthlyFee: Number(monthlyFee || 0),
        feeDueDay: Number(feeDueDay || 10),
      };

      if (editing) {
        await apiFetch(`/api/teacher/students/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setSuccess(`Updated profile for ${fullName}.`);
      } else {
        await apiFetch('/api/teacher/students', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSuccess(`Enrolled new student ${fullName}.`);
      }
      setFormOpen(false);
      await loadStudents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save student');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (s: Student) => {
    if (!window.confirm(`Remove student "${s.full_name}" (${s.student_id})? This deletes their attendance, marks, and fee records.`)) {
      return;
    }
    try {
      await apiFetch(`/api/teacher/students/${s.id}`, { method: 'DELETE' });
      setSuccess(`Removed student ${s.full_name}.`);
      await loadStudents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove student');
    }
  };

  const openProfile = async (s: Student) => {
    try {
      const res = await apiFetch(`/api/teacher/students/${s.id}`);
      setProfileData(res);
      setProfileOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load profile');
    }
  };

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-extrabold text-slate-900 dark:text-white">Student Management</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Enroll students, assign batches, update guardian details, and inspect individual academic profiles.
          </p>
        </div>
        <button type="button" onClick={openCreate} className={`${btnPrimary} w-full sm:w-auto`}>
          <Plus className="w-4 h-4" /> Add Student
        </button>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      {/* Search & Filter */}
      <Card className="p-4">
        <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by Student Name or ID (e.g. Aarav or STU-2026-001)..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={`${inputClass} pl-10`}
            />
          </div>
          <select
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
            className={`${inputClass} sm:w-56`}
          >
            <option value="">All Batches</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.batch_code})
              </option>
            ))}
          </select>
          <button type="submit" className={btnPrimary}>
            Search
          </button>
        </form>
      </Card>

      {loading ? (
        <LoadingState message="Loading students..." />
      ) : students.length === 0 ? (
        <EmptyState
          icon={<Users className="w-7 h-7" />}
          title="No Students Found"
          description="Try clearing your search filter or enroll a new student into a batch."
          action={
            <button type="button" onClick={openCreate} className={btnPrimary}>
              <Plus className="w-4 h-4" /> Add Student
            </button>
          }
        />
      ) : (
        <>
          {/* Mobile Card Layout */}
          <div className="md:hidden space-y-3">
            {students.map((s) => (
              <Card key={s.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-base text-slate-900 dark:text-white truncate">{s.full_name}</div>
                    <div className="text-xs text-indigo-600 dark:text-indigo-400 font-semibold">{s.student_id}</div>
                  </div>
                  <Badge variant={s.batch_id ? 'blue' : 'slate'} className="shrink-0">{s.batch_name}</Badge>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <span className="text-slate-500">Attendance</span>
                    <div className="mt-1">
                      <Badge variant={(s.attendance_pct || 0) >= 75 ? 'green' : 'amber'}>
                        {s.attendance_pct !== null ? `${s.attendance_pct}%` : 'No data'}
                      </Badge>
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <span className="text-slate-500">Monthly Fee</span>
                    <div className="font-bold text-slate-900 dark:text-white mt-1">{formatCurrency(s.monthly_fee)}</div>
                  </div>
                </div>

                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" /> Student: {s.phone}
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                    Guardian: {s.guardian_phone}
                    {s.guardian_whatsapp_consent === 1 ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    )}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => openProfile(s)}
                    className={`${btnSecondary} py-2 px-2 text-xs min-h-[40px]`}
                  >
                    <Eye className="w-3.5 h-3.5 text-blue-600" /> View
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(s)}
                    className={`${btnSecondary} py-2 px-2 text-xs min-h-[40px]`}
                  >
                    <Pencil className="w-3.5 h-3.5 text-indigo-600" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(s)}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-2 min-h-[40px] rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 text-xs font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                </div>
              </Card>
            ))}
          </div>

          {/* Desktop Table Layout */}
          <Card className="hidden md:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-3.5 px-4">Student</th>
                    <th className="py-3.5 px-4">Batch</th>
                    <th className="py-3.5 px-4">Contact & Guardian</th>
                    <th className="py-3.5 px-4">Attendance</th>
                    <th className="py-3.5 px-4">Monthly Fee</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800 text-sm">
                  {students.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">{s.full_name}</div>
                        <div className="text-xs text-indigo-600 dark:text-indigo-400 font-semibold">{s.student_id}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <Badge variant={s.batch_id ? 'blue' : 'slate'}>{s.batch_name}</Badge>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300">
                        <div className="flex items-center gap-1.5">
                          <Phone className="w-3 h-3 text-slate-400" /> {s.phone}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                          Guardian: {s.guardian_phone}
                          {s.guardian_whatsapp_consent === 1 ? (
                            <span title="WhatsApp Consent Active" className="inline-flex">
                              <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                            </span>
                          ) : (
                            <span title="No WhatsApp Consent" className="inline-flex">
                              <ShieldAlert className="w-3 h-3 text-amber-500" />
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <Badge variant={(s.attendance_pct || 0) >= 75 ? 'green' : 'amber'}>
                          {s.attendance_pct !== null ? `${s.attendance_pct}%` : 'No data'}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-slate-800 dark:text-slate-200">
                        {formatCurrency(s.monthly_fee)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openProfile(s)}
                            className="p-2 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/50 cursor-pointer"
                            title="View Profile"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(s)}
                            className="p-2 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 cursor-pointer"
                            title="Edit Student"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(s)}
                            className="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                            title="Remove Student"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {/* Add / Edit Student Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit Student (${editing.student_id})` : 'Enroll New Student'}
        subtitle="Set student credentials, guardian WhatsApp contact, batch assignment, and fee plan"
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Full Name</label>
              <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Unique Student ID (Optional)</label>
              <input
                type="text"
                placeholder="Auto-generated if blank"
                value={studentCode}
                onChange={(e) => setStudentCode(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>{editing ? 'New Password (leave blank to keep)' : 'Student Portal Password'}</label>
              <input
                type="password"
                required={!editing}
                placeholder={editing ? 'Unchanged' : 'Min 4 characters'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Assigned Batch</label>
              <select
                value={batchId}
                onChange={(e) => {
                  setBatchId(e.target.value);
                  const b = batches.find((x) => String(x.id) === e.target.value);
                  if (b && !editing) {
                    setMonthlyFee(String(b.monthly_fee));
                    setTotalCourseFee(String(b.monthly_fee * 12));
                  }
                }}
                className={inputClass}
              >
                <option value="">Unassigned</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.batch_code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Student Phone Number</label>
              <input type="text" required value={phone} onChange={(e) => setPhone(e.target.value)} className={inputClass} placeholder="+9198..." />
            </div>
            <div>
              <label className={labelClass}>Guardian Phone Number</label>
              <input type="text" required value={guardianPhone} onChange={(e) => setGuardianPhone(e.target.value)} className={inputClass} placeholder="+9198..." />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className={labelClass}>Admission Date</label>
              <input type="date" required value={admissionDate} onChange={(e) => setAdmissionDate(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Course Fee (₹)</label>
              <input type="number" min="0" value={totalCourseFee} onChange={(e) => setTotalCourseFee(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Monthly Fee (₹)</label>
              <input type="number" min="0" value={monthlyFee} onChange={(e) => setMonthlyFee(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Due Day (1-28)</label>
              <input type="number" min="1" max="28" value={feeDueDay} onChange={(e) => setFeeDueDay(e.target.value)} className={inputClass} />
            </div>
          </div>

          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/50 cursor-pointer">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="w-4 h-4 accent-emerald-600 rounded"
            />
            <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
              Guardian has provided WhatsApp opt-in consent for automated overdue fee reminders
            </span>
          </label>

          <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFormOpen(false)} className={`${btnSecondary} w-full sm:w-auto`}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={`${btnPrimary} w-full sm:w-auto`}>
              {saving ? 'Saving...' : editing ? 'Update Student' : 'Enroll Student'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Individual Student Profile Modal */}
      <Modal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        title={profileData ? `${profileData.student.full_name} (${profileData.student.student_id})` : 'Student Profile'}
        subtitle={profileData ? `${profileData.student.batch_name} • Admitted ${profileData.student.admission_date}` : ''}
        maxWidth="max-w-3xl"
      >
        {profileData && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60">
              <div className="text-xs space-y-1">
                <div><strong>Phone:</strong> {profileData.student.phone}</div>
                <div><strong>Guardian:</strong> {profileData.student.guardian_phone}</div>
                <div><strong>WhatsApp Consent:</strong> {profileData.student.guardian_whatsapp_consent ? 'Granted' : 'Declined'}</div>
              </div>
              <button
                type="button"
                onClick={() =>
                  downloadFile(
                    `/api/teacher/report-cards/${profileData.student.id}/pdf`,
                    `ReportCard-${profileData.student.student_id}.pdf`
                  )
                }
                className={`${btnPrimary} w-full sm:w-auto`}
              >
                <FileDown className="w-4 h-4" /> Download PDF Report Card
              </button>
            </div>

            {profileData.feeSummary && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Total Paid</div>
                  <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400">
                    {formatCurrency(profileData.feeSummary.totalPaid)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Pending Dues</div>
                  <div className="text-lg font-bold text-amber-600 dark:text-amber-400">
                    {formatCurrency(profileData.feeSummary.pendingAmount)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/40">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Fee Status</div>
                  <div className="mt-1">
                    <Badge
                      variant={
                        profileData.feeSummary.currentStatus === 'Paid'
                          ? 'green'
                          : profileData.feeSummary.currentStatus === 'Overdue'
                          ? 'red'
                          : 'amber'
                      }
                    >
                      {profileData.feeSummary.currentStatus}
                    </Badge>
                  </div>
                </div>
              </div>
            )}

            <div>
              <h4 className="font-display font-bold text-sm mb-2">Recent Examination Marks</h4>
              {profileData.testResults.length === 0 ? (
                <p className="text-xs text-slate-500">No exam marks recorded yet.</p>
              ) : (
                <div className="space-y-2">
                  {profileData.testResults.map((t: any) => (
                    <div key={t.test_id} className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
                      <div>
                        <div className="font-bold">{t.test_name}</div>
                        <div className="text-slate-500">{t.subject} • {t.test_date}</div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold text-indigo-600 dark:text-indigo-400">
                          {t.marks_obtained} / {t.max_marks}
                        </div>
                        {t.rank_position && (
                          <div className="text-slate-500">Rank #{t.rank_position}{t.is_tied ? ' (Tied)' : ''}</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="font-display font-bold text-sm mb-2">Recent Daily Feedback</h4>
              {profileData.dailyPerformance.length === 0 ? (
                <p className="text-xs text-slate-500">No daily feedback recorded yet.</p>
              ) : (
                <div className="space-y-2">
                  {profileData.dailyPerformance.slice(0, 4).map((p: any) => (
                    <div key={p.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs">
                      <div className="flex items-center justify-between font-semibold">
                        <span>{p.record_date}</span>
                        <span>HW: {p.homework_status} • Score: {p.performance_score}/10</span>
                      </div>
                      {p.comments && <p className="mt-1 text-slate-600 dark:text-slate-300">{p.comments}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
