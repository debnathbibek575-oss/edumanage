import { getDb } from '../db/database.ts';
import { getTeacherStudentFeeSummaries, type StudentFeeSummary } from './fees.ts';
import { logActivity } from './activity.ts';

export interface WhatsAppDispatchResult {
  checkedStudents: number;
  eligibleOverdueCount: number;
  sentCount: number;
  simulatedCount: number;
  skippedDuplicateCount: number;
  skippedNoConsentCount: number;
  failedCount: number;
  safeTestMode: boolean;
  providerMode: 'meta_cloud_api' | 'sandbox_simulation';
  logsCreated: Array<{
    studentCode: string;
    studentName: string;
    status: string;
    providerMode: string;
  }>;
}

export interface PhoneValidationResult {
  valid: boolean;
  e164: string;
  metaDigits: string;
  error?: string;
}

/**
 * Validates and formats an international phone number into strict E.164 (+<country><number>)
 * and Meta Cloud API digit format (<country><number>, 8 to 15 digits).
 */
export function validateInternationalPhone(rawPhone: string): PhoneValidationResult {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed) {
    return { valid: false, e164: '', metaDigits: '', error: 'Guardian phone number is missing.' };
  }

  let normalized = trimmed.replace(/[\s\-().]/g, '');
  if (normalized.startsWith('00')) {
    normalized = `+${normalized.slice(2)}`;
  }

  if (!normalized.startsWith('+')) {
    return {
      valid: false,
      e164: '',
      metaDigits: '',
      error: `Invalid international phone "${trimmed}". Must include country code starting with + (e.g. +919876543210).`,
    };
  }

  const digits = normalized.slice(1);
  if (!/^[1-9]\d{7,14}$/.test(digits)) {
    return {
      valid: false,
      e164: '',
      metaDigits: '',
      error: `Invalid E.164 phone "${trimmed}". Expected + followed by 8–15 digits with country code.`,
    };
  }

  return {
    valid: true,
    e164: `+${digits}`,
    metaDigits: digits,
  };
}

export function parseAllowlistPhones(rawList: string): Set<string> {
  const set = new Set<string>();
  for (const item of String(rawList || '').split(/[,;\n]/)) {
    const check = validateInternationalPhone(item);
    if (check.valid) {
      set.add(check.metaDigits);
    }
  }
  return set;
}

export interface MetaTemplatePayload {
  messaging_product: 'whatsapp';
  recipient_type: 'individual';
  to: string;
  type: 'template';
  template: {
    name: string;
    language: {
      code: string;
    };
    components: Array<{
      type: 'body';
      parameters: Array<{ type: 'text'; text: string }>;
    }>;
  };
}

export function buildTemplatePayload(params: {
  toDigits: string;
  templateName: string;
  templateLanguage: string;
  studentLabel: string;
  pendingAmountFormatted: string;
  pendingMonthsLabel: string;
  teacherInfo: string;
}): MetaTemplatePayload {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: params.toDigits,
    type: 'template',
    template: {
      name: params.templateName,
      language: {
        code: params.templateLanguage,
      },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: params.studentLabel },
            { type: 'text', text: params.pendingAmountFormatted },
            { type: 'text', text: params.pendingMonthsLabel },
            { type: 'text', text: params.teacherInfo },
          ],
        },
      ],
    },
  };
}

function buildReminderPreviewText(params: {
  instituteName: string;
  teacherName: string;
  templateName: string;
  templateLanguage: string;
  student: StudentFeeSummary;
}): string {
  const { instituteName, teacherName, templateName, templateLanguage, student } = params;
  return (
    `[Template: ${templateName} (${templateLanguage})]\n` +
    `Hello Parent/Guardian,\n` +
    `Fee payment reminder from *${instituteName}* (Teacher: ${teacherName}).\n` +
    `• Student: *${student.fullName}* (${student.studentCode})\n` +
    `• Pending Amount: *₹${student.pendingAmount.toLocaleString('en-IN')}*\n` +
    `• Pending Months: *${student.consecutiveUnpaidMonths} consecutive months*`
  );
}

async function resolveWhatsAppConfig(teacherId: number) {
  const db = await getDb();
  const settings = await db.queryOne<{
    enabled: number;
    phone_number_id: string;
    business_account_id: string;
    access_token: string;
    template_name: string;
    template_language: string;
    safe_test_mode: number;
    test_allowlist_phones: string;
    auto_check_enabled: number;
  }>('SELECT * FROM whatsapp_settings WHERE teacher_id = ?', teacherId);

  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || settings?.phone_number_id?.trim() || '';
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || settings?.access_token?.trim() || '';
  const templateName =
    settings?.template_name?.trim() || process.env.WHATSAPP_TEMPLATE_NAME?.trim() || 'fee_payment_reminder';
  const templateLanguage =
    settings?.template_language?.trim() || process.env.WHATSAPP_TEMPLATE_LANGUAGE?.trim() || 'en';

  const envSafeTestMode = process.env.WHATSAPP_SAFE_TEST_MODE;
  const safeTestMode =
    envSafeTestMode === 'true' ? true : envSafeTestMode === 'false' ? false : settings?.safe_test_mode === 1;

  const combinedAllowlist = [
    process.env.WHATSAPP_TEST_ALLOWLIST || '',
    settings?.test_allowlist_phones || '',
  ]
    .filter(Boolean)
    .join(',');

  return {
    enabled: settings ? settings.enabled === 1 : true,
    autoCheckEnabled: settings ? settings.auto_check_enabled === 1 : true,
    phoneNumberId,
    businessAccountId: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim() || settings?.business_account_id?.trim() || '',
    accessToken,
    hasEnvCredentials: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() && process.env.WHATSAPP_ACCESS_TOKEN?.trim()),
    templateName,
    templateLanguage,
    safeTestMode,
    allowlistSet: parseAllowlistPhones(combinedAllowlist),
    rawAllowlist: settings?.test_allowlist_phones || '',
    isLiveMeta: Boolean(phoneNumberId && accessToken),
  };
}

export async function getTeacherWhatsAppPublicSettings(teacherId: number) {
  const cfg = await resolveWhatsAppConfig(teacherId);
  return {
    enabled: cfg.enabled,
    phoneNumberId: cfg.phoneNumberId ? `***${cfg.phoneNumberId.slice(-4)}` : '',
    hasPhoneNumberId: Boolean(cfg.phoneNumberId),
    businessAccountId: cfg.businessAccountId ? `***${cfg.businessAccountId.slice(-4)}` : '',
    templateName: cfg.templateName,
    templateLanguage: cfg.templateLanguage,
    safeTestMode: cfg.safeTestMode,
    testAllowlistPhones: cfg.rawAllowlist,
    autoCheckEnabled: cfg.autoCheckEnabled,
    hasAccessToken: Boolean(cfg.accessToken),
    credentialsSource: cfg.hasEnvCredentials ? 'environment' : cfg.isLiveMeta ? 'teacher_settings' : 'none',
    providerMode: cfg.isLiveMeta ? 'meta_cloud_api' : 'sandbox_simulation',
  };
}

async function dispatchTemplateViaMetaCloudApi(params: {
  phoneNumberId: string;
  accessToken: string;
  payload: MetaTemplatePayload;
}): Promise<{ ok: boolean; httpStatus: number | null; messageId?: string; error?: string }> {
  const { phoneNumberId, accessToken, payload } = params;
  const apiVersion = process.env.WHATSAPP_API_VERSION || 'v21.0';
  const baseApiUrl = (process.env.WHATSAPP_API_BASE_URL || 'https://graph.facebook.com').replace(/\/+$/, '');
  const endpoint = `${baseApiUrl}/${apiVersion}/${encodeURIComponent(phoneNumberId)}/messages`;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });

    const json = (await response.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string; message_status?: string }>;
      error?: { message?: string; code?: number; type?: string; error_subcode?: number };
    };

    const messageId = json.messages?.[0]?.id;

    // Never mark a message as sent if Meta returned an error status, error object, or omitted message ID
    if (!response.ok || json.error || !messageId) {
      const codeStr = json.error?.code ? ` [Code ${json.error.code}]` : '';
      const detail = json.error?.message || `Meta API rejected request (HTTP ${response.status})`;
      return {
        ok: false,
        httpStatus: response.status,
        error: `${detail}${codeStr}`,
      };
    }

    return {
      ok: true,
      httpStatus: response.status,
      messageId,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: null,
      error: err instanceof Error ? err.message : 'Network error connecting to WhatsApp Cloud API',
    };
  }
}

export async function runAutomaticWhatsAppCheck(
  teacherId: number,
  options: { forceResend?: boolean; actorName?: string } = {}
): Promise<WhatsAppDispatchResult> {
  const db = await getDb();
  const teacher = await db.queryOne<{ id: number; name: string; institute_name: string }>(
    'SELECT id, name, institute_name FROM teachers WHERE id = ?',
    teacherId
  );

  if (!teacher) {
    throw new Error('Teacher not found');
  }

  const cfg = await resolveWhatsAppConfig(teacherId);
  const providerMode: 'meta_cloud_api' | 'sandbox_simulation' = cfg.isLiveMeta
    ? 'meta_cloud_api'
    : 'sandbox_simulation';

  const summaries = await getTeacherStudentFeeSummaries(teacherId);
  // Trigger condition: fees remain unpaid for 1 or more consecutive months (>= 1)
  const eligible = summaries.filter((s) => s.consecutiveUnpaidMonths >= 1 && s.pendingAmount > 0);

  const currentMonthKey = new Date().toISOString().slice(0, 7); // YYYY-MM

  const result: WhatsAppDispatchResult = {
    checkedStudents: summaries.length,
    eligibleOverdueCount: eligible.length,
    sentCount: 0,
    simulatedCount: 0,
    skippedDuplicateCount: 0,
    skippedNoConsentCount: 0,
    failedCount: 0,
    safeTestMode: cfg.safeTestMode,
    providerMode,
    logsCreated: [],
  };

  if (!cfg.enabled) {
    return result;
  }

  const dupSql = `SELECT id FROM whatsapp_logs
     WHERE teacher_id = ? AND student_id = ? AND reminder_cycle_key = ? AND status IN ('sent', 'simulated')`;
  const dupNoConsentSql = `SELECT id FROM whatsapp_logs
     WHERE teacher_id = ? AND student_id = ? AND reminder_cycle_key = ? AND status = 'skipped_no_consent'`;
  const insertLogSql = `INSERT INTO whatsapp_logs (
       teacher_id, student_id, guardian_phone, pending_amount, pending_months,
       reminder_cycle_key, message_text, template_name, template_language,
       provider_mode, status, provider_message_id, http_status, attempt_count, last_attempt_at, error_message
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'), ?)`;

  for (const student of eligible) {
    const cycleKey = `${currentMonthKey}-m${student.consecutiveUnpaidMonths}`;
    const messageText = buildReminderPreviewText({
      instituteName: teacher.institute_name,
      teacherName: teacher.name,
      templateName: cfg.templateName,
      templateLanguage: cfg.templateLanguage,
      student,
    });

    // 1. Guardian consent is mandatory
    if (!student.guardianWhatsappConsent) {
      result.skippedNoConsentCount++;
      if (!(await db.queryOne(dupNoConsentSql, teacherId, student.studentId, cycleKey))) {
        await db.run(
          insertLogSql,
          teacherId,
          student.studentId,
          student.guardianPhone,
          student.pendingAmount,
          student.consecutiveUnpaidMonths,
          cycleKey,
          messageText,
          cfg.templateName,
          cfg.templateLanguage,
          providerMode,
          'skipped_no_consent',
          '',
          null,
          'Guardian WhatsApp opt-in consent is disabled'
        );
        result.logsCreated.push({
          studentCode: student.studentCode,
          studentName: student.fullName,
          status: 'skipped_no_consent',
          providerMode,
        });
      }
      continue;
    }

    // 2. Duplicate prevention
    if (!options.forceResend && (await db.queryOne(dupSql, teacherId, student.studentId, cycleKey))) {
      result.skippedDuplicateCount++;
      continue;
    }

    // 3. International E.164 phone validation
    const phoneCheck = validateInternationalPhone(student.guardianPhone);
    if (!phoneCheck.valid) {
      result.failedCount++;
      await db.run(
        insertLogSql,
        teacherId,
        student.studentId,
        student.guardianPhone,
        student.pendingAmount,
        student.consecutiveUnpaidMonths,
        cycleKey,
        messageText,
        cfg.templateName,
        cfg.templateLanguage,
        providerMode,
        'failed',
        '',
        null,
        phoneCheck.error || 'Invalid international phone format'
      );
      result.logsCreated.push({
        studentCode: student.studentCode,
        studentName: student.fullName,
        status: 'failed',
        providerMode,
      });
      continue;
    }

    // 4. Safe Test Mode gate: never send real messages to non-allowlisted guardians
    if (cfg.safeTestMode && !cfg.allowlistSet.has(phoneCheck.metaDigits)) {
      result.simulatedCount++;
      const safeId = `safetest.sim.${Date.now()}.${student.studentId}`;
      await db.run(
        insertLogSql,
        teacherId,
        student.studentId,
        phoneCheck.e164,
        student.pendingAmount,
        student.consecutiveUnpaidMonths,
        cycleKey,
        messageText,
        cfg.templateName,
        cfg.templateLanguage,
        'sandbox_simulation',
        'simulated',
        safeId,
        null,
        'Safe Test Mode enabled: recipient not in test allowlist (blocked real send, simulated safely)'
      );
      result.logsCreated.push({
        studentCode: student.studentCode,
        studentName: student.fullName,
        status: 'simulated',
        providerMode: 'sandbox_simulation',
      });
      continue;
    }

    // 5. Live Meta Cloud API Template Dispatch vs Sandbox Simulation
    if (cfg.isLiveMeta) {
      const payload = buildTemplatePayload({
        toDigits: phoneCheck.metaDigits,
        templateName: cfg.templateName,
        templateLanguage: cfg.templateLanguage,
        studentLabel: `${student.fullName} (${student.studentCode})`,
        pendingAmountFormatted: `₹${student.pendingAmount.toLocaleString('en-IN')}`,
        pendingMonthsLabel: `${student.consecutiveUnpaidMonths} months`,
        teacherInfo: `${teacher.name} — ${teacher.institute_name}`,
      });

      const apiRes = await dispatchTemplateViaMetaCloudApi({
        phoneNumberId: cfg.phoneNumberId,
        accessToken: cfg.accessToken,
        payload,
      });

      if (apiRes.ok && apiRes.messageId) {
        result.sentCount++;
        await db.run(
          insertLogSql,
          teacherId,
          student.studentId,
          phoneCheck.e164,
          student.pendingAmount,
          student.consecutiveUnpaidMonths,
          cycleKey,
          messageText,
          cfg.templateName,
          cfg.templateLanguage,
          'meta_cloud_api',
          'sent',
          apiRes.messageId,
          apiRes.httpStatus,
          ''
        );
        result.logsCreated.push({
          studentCode: student.studentCode,
          studentName: student.fullName,
          status: 'sent',
          providerMode: 'meta_cloud_api',
        });
      } else {
        result.failedCount++;
        await db.run(
          insertLogSql,
          teacherId,
          student.studentId,
          phoneCheck.e164,
          student.pendingAmount,
          student.consecutiveUnpaidMonths,
          cycleKey,
          messageText,
          cfg.templateName,
          cfg.templateLanguage,
          'meta_cloud_api',
          'failed',
          '',
          apiRes.httpStatus,
          apiRes.error || 'Meta WhatsApp Cloud API rejected the request'
        );
        result.logsCreated.push({
          studentCode: student.studentCode,
          studentName: student.fullName,
          status: 'failed',
          providerMode: 'meta_cloud_api',
        });
      }
    } else {
      result.simulatedCount++;
      const simId = `sim.wamid.${Date.now()}.${student.studentId}`;
      await db.run(
        insertLogSql,
        teacherId,
        student.studentId,
        phoneCheck.e164,
        student.pendingAmount,
        student.consecutiveUnpaidMonths,
        cycleKey,
        messageText,
        cfg.templateName,
        cfg.templateLanguage,
        'sandbox_simulation',
        'simulated',
        simId,
        null,
        ''
      );
      result.logsCreated.push({
        studentCode: student.studentCode,
        studentName: student.fullName,
        status: 'simulated',
        providerMode: 'sandbox_simulation',
      });
    }
  }

  if (result.sentCount > 0 || result.simulatedCount > 0 || result.failedCount > 0) {
    await logActivity(
      teacherId,
      options.actorName ? 'teacher' : 'system',
      options.actorName || 'WhatsApp Auto-Notifier',
      'WHATSAPP_REMINDER',
      `Evaluated ${result.eligibleOverdueCount} overdue student(s): ${result.sentCount} sent, ${result.simulatedCount} simulated, ${result.failedCount} failed, ${result.skippedDuplicateCount} duplicate-prevented.`
    );
  }

  return result;
}

export async function retryWhatsAppLog(teacherId: number, logId: number) {
  const db = await getDb();
  const log = await db.queryOne<{
    id: number;
    student_id: number;
    student_name: string;
    student_code: string;
    current_guardian_phone: string;
    guardian_whatsapp_consent: number;
    teacher_name: string;
    institute_name: string;
    guardian_phone: string;
    pending_amount: number;
    pending_months: number;
    reminder_cycle_key: string;
    message_text: string;
    status: string;
  }>(
    `SELECT wl.*, s.full_name as student_name, s.student_id as student_code,
            s.guardian_phone as current_guardian_phone, s.guardian_whatsapp_consent,
            t.name as teacher_name, t.institute_name
     FROM whatsapp_logs wl
     JOIN students s ON s.id = wl.student_id
     JOIN teachers t ON t.id = wl.teacher_id
     WHERE wl.id = ? AND wl.teacher_id = ?`,
    logId,
    teacherId
  );

  if (!log) throw new Error('Notification log not found');

  const cfg = await resolveWhatsAppConfig(teacherId);
  const targetPhone = log.current_guardian_phone || log.guardian_phone;

  // Enforce mandatory consent on retry too
  if (log.guardian_whatsapp_consent !== 1) {
    await db.run(
      `UPDATE whatsapp_logs
       SET status = 'skipped_no_consent', error_message = 'Guardian WhatsApp opt-in consent is disabled',
           attempt_count = attempt_count + 1, last_attempt_at = datetime('now')
       WHERE id = ? AND teacher_id = ?`,
      logId,
      teacherId
    );
    return { status: 'skipped_no_consent', providerMode: cfg.isLiveMeta ? 'meta_cloud_api' : 'sandbox_simulation' };
  }

  // Enforce international E.164 phone format on retry
  const phoneCheck = validateInternationalPhone(targetPhone);
  if (!phoneCheck.valid) {
    await db.run(
      `UPDATE whatsapp_logs
       SET status = 'failed', error_message = ?, http_status = NULL,
           attempt_count = attempt_count + 1, last_attempt_at = datetime('now')
       WHERE id = ? AND teacher_id = ?`,
      phoneCheck.error || 'Invalid international phone format',
      logId,
      teacherId
    );
    return { status: 'failed', error: phoneCheck.error };
  }

  // Safe Test Mode gate on retry
  if (cfg.safeTestMode && !cfg.allowlistSet.has(phoneCheck.metaDigits)) {
    await db.run(
      `UPDATE whatsapp_logs
       SET status = 'simulated', provider_mode = 'sandbox_simulation',
           provider_message_id = ?, http_status = NULL,
           error_message = 'Safe Test Mode enabled: recipient not in test allowlist (simulated safely)',
           attempt_count = attempt_count + 1, last_attempt_at = datetime('now')
       WHERE id = ? AND teacher_id = ?`,
      `safetest.retry.${Date.now()}`,
      logId,
      teacherId
    );
    return { status: 'simulated', providerMode: 'sandbox_simulation' };
  }

  if (cfg.isLiveMeta) {
    const payload = buildTemplatePayload({
      toDigits: phoneCheck.metaDigits,
      templateName: cfg.templateName,
      templateLanguage: cfg.templateLanguage,
      studentLabel: `${log.student_name} (${log.student_code})`,
      pendingAmountFormatted: `₹${Number(log.pending_amount).toLocaleString('en-IN')}`,
      pendingMonthsLabel: `${log.pending_months} months`,
      teacherInfo: `${log.teacher_name} — ${log.institute_name}`,
    });

    const apiRes = await dispatchTemplateViaMetaCloudApi({
      phoneNumberId: cfg.phoneNumberId,
      accessToken: cfg.accessToken,
      payload,
    });

    if (apiRes.ok && apiRes.messageId) {
      await db.run(
        `UPDATE whatsapp_logs
         SET status = 'sent', provider_mode = 'meta_cloud_api', guardian_phone = ?,
             template_name = ?, template_language = ?,
             provider_message_id = ?, http_status = ?, error_message = '',
             attempt_count = attempt_count + 1, last_attempt_at = datetime('now')
         WHERE id = ? AND teacher_id = ?`,
        phoneCheck.e164,
        cfg.templateName,
        cfg.templateLanguage,
        apiRes.messageId,
        apiRes.httpStatus,
        logId,
        teacherId
      );
      return { status: 'sent', providerMode: 'meta_cloud_api', messageId: apiRes.messageId };
    }

    await db.run(
      `UPDATE whatsapp_logs
       SET status = 'failed', provider_mode = 'meta_cloud_api', guardian_phone = ?,
           template_name = ?, template_language = ?,
           provider_message_id = '', http_status = ?, error_message = ?,
           attempt_count = attempt_count + 1, last_attempt_at = datetime('now')
       WHERE id = ? AND teacher_id = ?`,
      phoneCheck.e164,
      cfg.templateName,
      cfg.templateLanguage,
      apiRes.httpStatus,
      apiRes.error || 'Retry failed',
      logId,
      teacherId
    );
    return { status: 'failed', httpStatus: apiRes.httpStatus, error: apiRes.error };
  }

  await db.run(
    `UPDATE whatsapp_logs
     SET status = 'simulated', provider_mode = 'sandbox_simulation', guardian_phone = ?,
         template_name = ?, template_language = ?,
         provider_message_id = ?, http_status = NULL, error_message = '',
         attempt_count = attempt_count + 1, last_attempt_at = datetime('now')
     WHERE id = ? AND teacher_id = ?`,
    phoneCheck.e164,
    cfg.templateName,
    cfg.templateLanguage,
    `sim.retry.${Date.now()}`,
    logId,
    teacherId
  );
  return { status: 'simulated', providerMode: 'sandbox_simulation' };
}
