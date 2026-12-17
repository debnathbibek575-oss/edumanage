import React, { useEffect, useState } from 'react';
import {
  Wallet,
  MessageSquareMore,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Send,
  RefreshCw,
  Settings,
  Receipt,
  CalendarPlus,
} from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { apiFetch, formatCurrency } from '../../lib/api';
import {
  AlertBanner,
  Badge,
  Card,
  LoadingState,
  Modal,
  StatCard,
  btnPrimary,
  btnSecondary,
  inputClass,
  labelClass,
} from '../../components/UI';

export const FeesPage: React.FC = () => {
  const [tab, setTab] = useState<'ledger' | 'whatsapp' | 'collections'>('ledger');
  const [summaries, setSummaries] = useState<any[]>([]);
  const [totals, setTotals] = useState<any>({});
  const [batches, setBatches] = useState<any[]>([]);
  const [batchFilter, setBatchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [collections, setCollections] = useState<any>({ monthlyCollections: [], recentPayments: [] });
  const [waLogs, setWaLogs] = useState<any[]>([]);
  const [waSettings, setWaSettings] = useState<any>({
    enabled: true,
    phoneNumberId: '',
    phoneNumberIdInput: '',
    businessAccountId: '',
    businessAccountIdInput: '',
    accessToken: '',
    templateName: 'fee_payment_reminder',
    templateLanguage: 'en',
    safeTestMode: false,
    testAllowlistPhones: '',
    autoCheckEnabled: true,
    hasAccessToken: false,
    hasPhoneNumberId: false,
    credentialsSource: 'none',
    providerMode: 'sandbox_simulation',
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Payment Modal
  const [payStudent, setPayStudent] = useState<any>(null);
  const [payDetail, setPayDetail] = useState<any>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payMethod, setPayMethod] = useState('UPI');
  const [payNote, setPayNote] = useState('');
  const [submittingPay, setSubmittingPay] = useState(false);

  // Generate Monthly Dues Modal
  const [genOpen, setGenOpen] = useState(false);
  const [billingMonth, setBillingMonth] = useState(new Date().toISOString().slice(0, 7));

  // WhatsApp Settings Modal
  const [waModalOpen, setWaModalOpen] = useState(false);
  const [checkingWa, setCheckingWa] = useState(false);

  const loadAll = async () => {
    try {
      const qs = new URLSearchParams();
      if (batchFilter) qs.set('batchId', batchFilter);
      if (statusFilter) qs.set('status', statusFilter);

      const [fRes, bRes, cRes, wLogsRes, wSetRes] = await Promise.all([
        apiFetch<{ summaries: any[]; totals: any }>(`/api/teacher/fees/summary?${qs.toString()}`),
        apiFetch<{ batches: any[] }>('/api/teacher/batches'),
        apiFetch('/api/teacher/fees/collections'),
        apiFetch<{ logs: any[] }>('/api/teacher/whatsapp/logs'),
        apiFetch<{ settings: any }>('/api/teacher/whatsapp/settings'),
      ]);

      setSummaries(fRes.summaries);
      setTotals(fRes.totals);
      setBatches(bRes.batches);
      setCollections(cRes);
      setWaLogs(wLogsRes.logs);
      setWaSettings((prev: any) => ({
        ...prev,
        ...wSetRes.settings,
        phoneNumberIdInput: '',
        businessAccountIdInput: '',
        accessToken: '',
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load fees data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [batchFilter, statusFilter]);

  const openStudentLedger = async (s: any) => {
    setPayStudent(s);
    setPayAmount(s.pendingAmount > 0 ? String(s.pendingAmount) : String(s.monthlyFee));
    setPayNote('');
    try {
      const detail = await apiFetch(`/api/teacher/fees/student/${s.studentId}`);
      setPayDetail(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load student ledger');
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payStudent) return;
    setSubmittingPay(true);
    setError('');
    try {
      const res = await apiFetch<{ payment: { receiptNo: string } }>('/api/teacher/fees/payments', {
        method: 'POST',
        body: JSON.stringify({
          studentId: payStudent.studentId,
          amount: Number(payAmount),
          paymentDate: payDate,
          paymentMethod: payMethod,
          note: payNote,
        }),
      });
      setSuccess(`Recorded payment (${res.payment.receiptNo}) for ${payStudent.fullName}.`);
      const detail = await apiFetch(`/api/teacher/fees/student/${payStudent.studentId}`);
      setPayDetail(detail);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record payment');
    } finally {
      setSubmittingPay(false);
    }
  };

  const handleMarkDuePaid = async (dueId: number) => {
    try {
      await apiFetch(`/api/teacher/fees/dues/${dueId}/mark-paid`, { method: 'PUT' });
      setSuccess('Marked monthly fee due as Paid.');
      if (payStudent) {
        const detail = await apiFetch(`/api/teacher/fees/student/${payStudent.studentId}`);
        setPayDetail(detail);
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark paid');
    }
  };

  const handleGenerateDues = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ created: number }>('/api/teacher/fees/dues/generate', {
        method: 'POST',
        body: JSON.stringify({ billingMonth }),
      });
      setSuccess(`Generated ${res.created} monthly fee record(s) for ${billingMonth}.`);
      setGenOpen(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate dues');
    }
  };

  const handleRunWhatsAppCheck = async (forceResend = false) => {
    setCheckingWa(true);
    setError('');
    try {
      const res = await apiFetch<{ result: any }>('/api/teacher/whatsapp/check', {
        method: 'POST',
        body: JSON.stringify({ forceResend }),
      });
      const r = res.result;
      setSuccess(
        `WhatsApp Check Complete: ${r.eligibleOverdueCount} student(s) with >=1 unpaid month | Sent: ${r.sentCount}, Simulated: ${r.simulatedCount}, Skipped Duplicate: ${r.skippedDuplicateCount}, No Consent: ${r.skippedNoConsentCount}, Failed: ${r.failedCount}.`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'WhatsApp check failed');
    } finally {
      setCheckingWa(false);
    }
  };

  const handleRetryLog = async (logId: number) => {
    try {
      await apiFetch(`/api/teacher/whatsapp/logs/${logId}/retry`, { method: 'POST' });
      setSuccess('Retried WhatsApp reminder delivery.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retry failed');
    }
  };

  const handleSaveWaSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/teacher/whatsapp/settings', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: waSettings.enabled,
          phoneNumberId: waSettings.phoneNumberIdInput || undefined,
          businessAccountId: waSettings.businessAccountIdInput || undefined,
          accessToken: waSettings.accessToken || undefined,
          templateName: waSettings.templateName,
          templateLanguage: waSettings.templateLanguage,
          safeTestMode: Boolean(waSettings.safeTestMode),
          testAllowlistPhones: waSettings.testAllowlistPhones || '',
          autoCheckEnabled: waSettings.autoCheckEnabled,
        }),
      });
      setSuccess('Saved WhatsApp Business Platform API settings.');
      setWaModalOpen(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save WhatsApp settings');
    }
  };

  if (loading) return <LoadingState message="Loading fees & WhatsApp logs..." />;

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-extrabold text-slate-900 dark:text-white">
            Fees Management & WhatsApp Alerts
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage course &amp; monthly fees, record partial payments, and trigger automatic WhatsApp guardian reminders (1+ unpaid month).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2">
          <button type="button" onClick={() => setGenOpen(true)} className={btnSecondary}>
            <CalendarPlus className="w-4 h-4 text-indigo-500" /> Generate Monthly Dues
          </button>
          <button type="button" disabled={checkingWa} onClick={() => handleRunWhatsAppCheck(false)} className={btnPrimary}>
            <Send className="w-4 h-4" /> {checkingWa ? 'Checking...' : 'Run Auto WhatsApp Check'}
          </button>
        </div>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title="Total Collected"
          value={formatCurrency(totals.totalCollected || 0)}
          subtitle="All verified receipts"
          icon={<Wallet className="w-5 h-5" />}
          gradient="from-emerald-500 to-teal-600"
        />
        <StatCard
          title="Total Pending"
          value={formatCurrency(totals.totalPending || 0)}
          subtitle="Outstanding course dues"
          icon={<AlertTriangle className="w-5 h-5" />}
          gradient="from-amber-500 to-orange-600"
        />
        <StatCard
          title="Overdue Students"
          value={totals.overdueStudentsCount || 0}
          subtitle={formatCurrency(totals.totalOverdue || 0) + ' overdue'}
          icon={<Receipt className="w-5 h-5" />}
          gradient="from-rose-500 to-pink-600"
        />
        <StatCard
          title="1+ Month Unpaid"
          value={totals.eligibleWhatsappCount || 0}
          subtitle="Eligible for WhatsApp alert"
          icon={<MessageSquareMore className="w-5 h-5" />}
          gradient="from-indigo-600 to-purple-600"
        />
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex sm:inline-flex overflow-x-auto p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 gap-1 max-w-full">
        {[
          { id: 'ledger', label: 'Student Fee Records' },
          { id: 'whatsapp', label: `WhatsApp Logs (${waLogs.length})` },
          { id: 'collections', label: 'Monthly Collections & Receipts' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as any)}
            className={`px-3.5 sm:px-4 py-2 min-h-[38px] rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              tab === t.id
                ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'ledger' && (
        <div className="space-y-4">
          <Card className="p-4 flex flex-col sm:flex-row gap-3 items-center justify-between">
            <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
              <select value={batchFilter} onChange={(e) => setBatchFilter(e.target.value)} className={`${inputClass} sm:w-56`}>
                <option value="">All Batches</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${inputClass} sm:w-44`}>
                <option value="">All Statuses</option>
                <option value="Paid">Paid</option>
                <option value="Pending">Pending</option>
                <option value="Overdue">Overdue</option>
              </select>
            </div>
            <div className="text-xs text-slate-500">Showing {summaries.length} student fee account(s)</div>
          </Card>

          {/* Mobile Fee Records Cards */}
          <div className="lg:hidden space-y-3">
            {summaries.map((s) => (
              <Card key={s.studentId} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white truncate">{s.fullName}</div>
                    <div className="text-xs text-slate-500 truncate">{s.studentCode} • {s.batchName}</div>
                    <div className="text-xs text-slate-500 mt-0.5">Guardian: {s.guardianPhone}</div>
                  </div>
                  <Badge
                    variant={s.currentStatus === 'Paid' ? 'green' : s.currentStatus === 'Overdue' ? 'red' : 'amber'}
                    className="shrink-0"
                  >
                    {s.currentStatus}
                  </Badge>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40">
                    <div className="text-[10px] text-slate-500 uppercase">Paid</div>
                    <div className="font-bold text-emerald-700 dark:text-emerald-300">{formatCurrency(s.totalPaid)}</div>
                  </div>
                  <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/40">
                    <div className="text-[10px] text-slate-500 uppercase">Pending</div>
                    <div className="font-bold text-amber-700 dark:text-amber-300">{formatCurrency(s.pendingAmount)}</div>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800">
                    <div className="text-[10px] text-slate-500 uppercase">Unpaid</div>
                    <div className="font-bold">{s.consecutiveUnpaidMonths}m</div>
                  </div>
                </div>

                <button type="button" onClick={() => openStudentLedger(s)} className={`${btnPrimary} w-full`}>
                  <Plus className="w-4 h-4" /> Manage / Record Payment
                </button>
              </Card>
            ))}
          </div>

          {/* Desktop Fee Records Table */}
          <Card className="hidden lg:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 text-[11px] font-bold uppercase text-slate-500">
                    <th className="py-3.5 px-4">Student</th>
                    <th className="py-3.5 px-4">Batch</th>
                    <th className="py-3.5 px-4">Monthly / Paid</th>
                    <th className="py-3.5 px-4">Pending</th>
                    <th className="py-3.5 px-4">Consecutive Unpaid</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                  {summaries.map((s) => (
                    <tr key={s.studentId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">{s.fullName}</div>
                        <div className="text-xs text-slate-500">
                          {s.studentCode} • Guardian: {s.guardianPhone}
                        </div>
                      </td>
                      <td className="py-3 px-4">{s.batchName}</td>
                      <td className="py-3 px-4">
                        <div className="font-semibold">{formatCurrency(s.totalPaid)} paid</div>
                        <div className="text-xs text-slate-500">{formatCurrency(s.monthlyFee)}/mo</div>
                      </td>
                      <td className="py-3 px-4 font-bold text-amber-600 dark:text-amber-400">
                        {formatCurrency(s.pendingAmount)}
                      </td>
                      <td className="py-3 px-4">
                        <Badge variant={s.consecutiveUnpaidMonths >= 1 ? 'red' : 'green'}>
                          {s.consecutiveUnpaidMonths} month(s)
                        </Badge>
                      </td>
                      <td className="py-3 px-4">
                        <Badge
                          variant={
                            s.currentStatus === 'Paid' ? 'green' : s.currentStatus === 'Overdue' ? 'red' : 'amber'
                          }
                        >
                          {s.currentStatus}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button type="button" onClick={() => openStudentLedger(s)} className={`${btnPrimary} py-1.5 px-3 text-xs`}>
                          <Plus className="w-3.5 h-3.5" /> Manage / Pay
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'whatsapp' && (
        <div className="space-y-4">
          <Card className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-blue-500/10">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display font-bold text-base">WhatsApp Business Platform API</h3>
                <Badge variant={waSettings.providerMode === 'meta_cloud_api' ? 'green' : 'purple'}>
                  {waSettings.providerMode === 'meta_cloud_api' ? 'Live Meta Cloud API' : 'Sandbox Simulation Mode'}
                </Badge>
                {waSettings.safeTestMode && <Badge variant="amber">Safe Test Mode Active</Badge>}
                <Badge variant="blue">
                  Template: {waSettings.templateName} ({waSettings.templateLanguage})
                </Badge>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                Sends Meta-approved template reminders to consented guardians with international phone validation when fees remain unpaid for 1 or more consecutive months.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2 shrink-0">
              <button type="button" onClick={() => setWaModalOpen(true)} className={btnSecondary}>
                <Settings className="w-4 h-4" /> API Settings
              </button>
              <button type="button" onClick={() => handleRunWhatsAppCheck(false)} className={btnPrimary}>
                <Send className="w-4 h-4" /> Check & Notify Now
              </button>
            </div>
          </Card>

          {/* Mobile WhatsApp Logs */}
          <div className="lg:hidden space-y-3">
            {waLogs.length === 0 ? (
              <Card className="p-6 text-center text-sm text-slate-500">
                No WhatsApp notifications logged yet. Tap &ldquo;Check &amp; Notify Now&rdquo; to evaluate overdue students.
              </Card>
            ) : (
              waLogs.map((log) => (
                <Card key={log.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                        {log.student_name} ({log.student_code})
                      </div>
                      <div className="text-slate-500">{log.guardian_phone}</div>
                    </div>
                    <Badge
                      variant={
                        log.status === 'sent'
                          ? 'green'
                          : log.status === 'simulated'
                          ? 'blue'
                          : log.status === 'failed'
                          ? 'red'
                          : 'amber'
                      }
                      className="shrink-0"
                    >
                      {log.status}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between font-semibold">
                    <span className="text-rose-600">
                      Pending: {formatCurrency(log.pending_amount)} ({log.pending_months}m)
                    </span>
                    <span className="text-slate-400">{log.provider_mode}</span>
                  </div>
                  <p className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 whitespace-pre-line">
                    {log.message_text}
                  </p>
                  {log.error_message && <p className="text-rose-600">{log.error_message}</p>}
                  <div className="flex items-center justify-between gap-2 pt-1 text-slate-400">
                    <span>
                      {log.created_at} • Attempts: {log.attempt_count || 1}
                      {log.http_status ? ` • HTTP ${log.http_status}` : ''}
                    </span>
                    {log.status === 'failed' && (
                      <button
                        type="button"
                        onClick={() => handleRetryLog(log.id)}
                        className={`${btnSecondary} py-1.5 px-3 text-xs min-h-[36px]`}
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Retry
                      </button>
                    )}
                  </div>
                </Card>
              ))
            )}
          </div>

          <Card className="hidden lg:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 text-[11px] font-bold uppercase text-slate-500">
                    <th className="py-3 px-4">Student & Guardian</th>
                    <th className="py-3 px-4">Pending</th>
                    <th className="py-3 px-4">Message Preview</th>
                    <th className="py-3 px-4">Mode & Status</th>
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-4 text-right">Retry</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                  {waLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-500">
                        No WhatsApp notifications logged yet. Click &ldquo;Check &amp; Notify Now&rdquo; to evaluate overdue students.
                      </td>
                    </tr>
                  ) : (
                    waLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-3 px-4">
                          <div className="font-bold">{log.student_name} ({log.student_code})</div>
                          <div className="text-xs text-slate-500">{log.guardian_phone}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-rose-600">{formatCurrency(log.pending_amount)}</div>
                          <div className="text-xs text-slate-500">{log.pending_months} months</div>
                        </td>
                        <td className="py-3 px-4 max-w-xs">
                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-3 whitespace-pre-line">
                            {log.message_text}
                          </p>
                          {log.error_message && (
                            <p className="text-[11px] text-rose-600 mt-1">{log.error_message}</p>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="space-y-1">
                            <Badge
                              variant={
                                log.status === 'sent'
                                  ? 'green'
                                  : log.status === 'simulated'
                                  ? 'blue'
                                  : log.status === 'failed'
                                  ? 'red'
                                  : 'amber'
                              }
                            >
                              {log.status}
                            </Badge>
                            <div className="text-[10px] text-slate-400">
                              {log.provider_mode}
                              {log.http_status ? ` • HTTP ${log.http_status}` : ''}
                              {log.attempt_count > 1 ? ` • ${log.attempt_count} attempts` : ''}
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-500">{log.created_at}</td>
                        <td className="py-3 px-4 text-right">
                          {log.status === 'failed' && (
                            <button
                              type="button"
                              onClick={() => handleRetryLog(log.id)}
                              className={`${btnSecondary} py-1 px-2.5 text-xs`}
                            >
                              <RefreshCw className="w-3.5 h-3.5" /> Retry
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'collections' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <Card className="p-4 sm:p-5">
            <h3 className="font-display font-bold text-base mb-4">Monthly Fee Collection Trend</h3>
            <div className="h-56 sm:h-64 min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={collections.monthlyCollections} margin={{ top: 5, right: 8, left: -12, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                  <XAxis dataKey="month" tick={{ fontSize: 12 }} stroke="#64748b" />
                  <YAxis tick={{ fontSize: 12 }} stroke="#64748b" />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '12px',
                      border: 'none',
                      backgroundColor: 'rgba(15,23,42,0.92)',
                      color: '#fff',
                    }}
                  />
                  <Bar dataKey="collected" name="Collected (₹)" fill="#10b981" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card className="p-5">
            <h3 className="font-display font-bold text-base mb-4">Recent Payment Receipts</h3>
            <div className="space-y-2.5 max-h-72 overflow-y-auto">
              {collections.recentPayments.map((p: any) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {p.full_name} ({p.student_code})
                    </div>
                    <div className="text-slate-500">
                      {p.receipt_no} • {p.payment_date} • {p.payment_method}
                    </div>
                  </div>
                  <div className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400">
                    +{formatCurrency(p.amount)}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* Student Payment & Fee Ledger Modal */}
      <Modal
        open={Boolean(payStudent)}
        onClose={() => setPayStudent(null)}
        title={payStudent ? `Fee Ledger — ${payStudent.fullName}` : ''}
        subtitle={payStudent ? `${payStudent.studentCode} • ${payStudent.batchName}` : ''}
        maxWidth="max-w-3xl"
      >
        {payStudent && payDetail && (
          <div className="space-y-5">
            <form onSubmit={handleRecordPayment} className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-3">
              <h4 className="font-display font-bold text-sm">Record Full or Partial Payment</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className={labelClass}>Amount (₹)</label>
                  <input type="number" min="1" step="1" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>Payment Date</label>
                  <input type="date" required value={payDate} onChange={(e) => setPayDate(e.target.value)} className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>Method</label>
                  <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className={inputClass}>
                    <option value="UPI">UPI</option>
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Card">Card</option>
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Note</label>
                  <input type="text" placeholder="Optional" value={payNote} onChange={(e) => setPayNote(e.target.value)} className={inputClass} />
                </div>
              </div>
              <div className="flex justify-end">
                <button type="submit" disabled={submittingPay} className={btnPrimary}>
                  <CheckCircle2 className="w-4 h-4" /> {submittingPay ? 'Recording...' : 'Record Payment'}
                </button>
              </div>
            </form>

            <div>
              <h4 className="font-display font-bold text-sm mb-2">Monthly Billing Dues</h4>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden text-xs">
                {payDetail.dues.map((d: any) => (
                  <div key={d.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 bg-white dark:bg-slate-900">
                    <div>
                      <span className="font-bold">{d.billing_month}</span>
                      <span className="text-slate-500 ml-2">Due: {d.due_date}</span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2.5">
                      <span>
                        Paid {formatCurrency(d.amount_paid)} / {formatCurrency(d.amount_due)}
                      </span>
                      <Badge variant={d.status === 'Paid' ? 'green' : d.status === 'Overdue' ? 'red' : 'amber'}>
                        {d.status}
                      </Badge>
                      {d.status !== 'Paid' && (
                        <button
                          type="button"
                          onClick={() => handleMarkDuePaid(d.id)}
                          className="px-3 py-1.5 min-h-[34px] rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 cursor-pointer"
                        >
                          Mark Paid
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="font-display font-bold text-sm mb-2">Payment History</h4>
              <div className="space-y-1.5 max-h-40 overflow-y-auto text-xs">
                {payDetail.payments.length === 0 ? (
                  <p className="text-slate-500">No payments recorded yet.</p>
                ) : (
                  payDetail.payments.map((p: any) => (
                    <div key={p.id} className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                      <span>
                        <strong>{p.receipt_no}</strong> • {p.payment_date} ({p.payment_method}) {p.note ? `— ${p.note}` : ''}
                      </span>
                      <strong className="text-emerald-600">{formatCurrency(p.amount)}</strong>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Generate Monthly Dues Modal */}
      <Modal open={genOpen} onClose={() => setGenOpen(false)} title="Generate Monthly Fee Dues">
        <form onSubmit={handleGenerateDues} className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Creates monthly tuition fee invoices for all enrolled students for the selected month (skipping students who already have an invoice for that month).
          </p>
          <div>
            <label className={labelClass}>Billing Month</label>
            <input type="month" required value={billingMonth} onChange={(e) => setBillingMonth(e.target.value)} className={inputClass} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setGenOpen(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" className={btnPrimary}>Generate Dues</button>
          </div>
        </form>
      </Modal>

      {/* WhatsApp API Settings Modal */}
      <Modal
        open={waModalOpen}
        onClose={() => setWaModalOpen(false)}
        title="WhatsApp Business Platform API Settings"
        subtitle="Configure Meta Cloud API credentials, approved message template, and Safe Test Mode"
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveWaSettings} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>WhatsApp Phone Number ID</label>
              <input
                type="text"
                placeholder={
                  waSettings.hasPhoneNumberId
                    ? `Configured (${waSettings.phoneNumberId}) — leave blank to keep`
                    : 'e.g. 104238492012345'
                }
                value={waSettings.phoneNumberIdInput || ''}
                onChange={(e) => setWaSettings({ ...waSettings, phoneNumberIdInput: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>WhatsApp Business Account ID</label>
              <input
                type="text"
                placeholder={
                  waSettings.businessAccountId
                    ? `Configured (${waSettings.businessAccountId}) — leave blank to keep`
                    : 'Optional WABA ID'
                }
                value={waSettings.businessAccountIdInput || ''}
                onChange={(e) => setWaSettings({ ...waSettings, businessAccountIdInput: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label className={labelClass}>Permanent / System Access Token</label>
            <input
              type="password"
              placeholder={waSettings.hasAccessToken ? 'Token configured securely (leave blank to keep)' : 'EAAG...'}
              value={waSettings.accessToken}
              onChange={(e) => setWaSettings({ ...waSettings, accessToken: e.target.value })}
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Meta Approved Template Name</label>
              <input
                type="text"
                required
                placeholder="fee_payment_reminder"
                value={waSettings.templateName}
                onChange={(e) => setWaSettings({ ...waSettings, templateName: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Template Language Code</label>
              <input
                type="text"
                required
                placeholder="en or en_US"
                value={waSettings.templateLanguage}
                onChange={(e) => setWaSettings({ ...waSettings, templateLanguage: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 space-y-3">
            <label className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(waSettings.safeTestMode)}
                onChange={(e) => setWaSettings({ ...waSettings, safeTestMode: e.target.checked })}
                className="w-4 h-4 accent-amber-600"
              />
              Enable Safe Test Mode (never send real WhatsApp messages to unapproved guardians)
            </label>
            <div>
              <label className={labelClass}>Test Allowlist Numbers (International E.164, comma-separated)</label>
              <input
                type="text"
                placeholder="+919800000001, +919800000002"
                value={waSettings.testAllowlistPhones || ''}
                onChange={(e) => setWaSettings({ ...waSettings, testAllowlistPhones: e.target.value })}
                className={inputClass}
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                When Safe Test Mode is on, only allowlisted numbers trigger Meta API sends; all other guardians are safely simulated.
              </p>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={waSettings.autoCheckEnabled}
              onChange={(e) => setWaSettings({ ...waSettings, autoCheckEnabled: e.target.checked })}
              className="w-4 h-4 accent-emerald-600"
            />
            Enable automatic scheduled overdue checks (1+ consecutive unpaid month)
          </label>
          <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
            <button type="button" onClick={() => setWaModalOpen(false)} className={`${btnSecondary} w-full sm:w-auto`}>Cancel</button>
            <button type="submit" className={`${btnPrimary} w-full sm:w-auto`}>Save Configuration</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
