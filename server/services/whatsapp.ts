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
  logsCreated: Array<{
    studentCode: string;
    studentName: string;
    status: string;
    providerMode: string;
  }>;
}

function normalizePhone(phone: string): string {
  return phone.replace(/[^0-9]/g, '');
}

function buildReminderMessage(instituteName: string, s: StudentFeeSummary): string {
  return (
    `Hello Parent/Guardian,\n` +
    `This is an automated fee payment reminder from *${instituteName}*.\n\n` +
    `• Student Name: *${s.fullName}* (${s.studentCode})\n` +
    `• Pending Amount: *₹${s.pendingAmount.toLocaleString('en-IN')}*\n` +
    `• Number of Consecutive Pending Months: *${s.consecutiveUnpaidMonths} months*\n\n` +
    `Kindly clear the pending coaching dues at your earliest convenience to avoid interruption in classes. Thank you!`
  );
}

async function dispatchViaMetaCloudApi(params: {
  phoneNumberId: string;
  accessToken: string;
  toPhone: string;
  messageText: string;
}): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const { phoneNumberId, accessToken, toPhone, messageText } = params;
  const apiVersion = process.env.WHATSAPP_API_VERSION || 'v21.0';
  const endpoint = `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(phoneNumberId)}/messages`;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: normalizePhone(toPhone),
        type: 'text',
        text: {
          preview_url: false,
          body: messageText,
        },
      }),
    });

    const json = (await response.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };

    if (!response.ok) {
      return {
        ok: false,
        error: json.error?.message || `Meta API HTTP ${response.status}`,
      };
    }

    return {
      ok: true,
      messageId: json.messages?.[0]?.id || `wamid.${Date.now()}`,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error connecting to WhatsApp Cloud API',
    };
  }
}

export async function runAutomaticWhatsAppCheck(
  teacherId: number,
  options: { forceResend?: boolean; actorName?: string } = {}
): Promise<WhatsAppDispatchResult> {
  const db = getDb();
  const teacher = db
    .prepare('SELECT id, name, institute_name FROM teachers WHERE id = ?')
    .get(teacherId) as { id: number; name: string; institute_name: string } | undefined;

  if (!teacher) {
    throw new Error('Teacher not found');
  }

  const settings = db
    .prepare('SELECT * FROM whatsapp_settings WHERE teacher_id = ?')
    .get(teacherId) as
    | {
        enabled: number;
        phone_number_id: string;
        access_token: string;
        auto_check_enabled: number;
      }
    | undefined;

  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || settings?.phone_number_id?.trim() || '';
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || settings?.access_token?.trim() || '';
  const isLiveMeta = Boolean(phoneNumberId && accessToken);
  const providerMode: 'meta_cloud_api' | 'sandbox_simulation' = isLiveMeta ? 'meta_cloud_api' : 'sandbox_simulation';

  const summaries = getTeacherStudentFeeSummaries(teacherId);
  // Trigger condition: fees remain unpaid for more than two consecutive months (> 2 => >= 3)
  const eligible = summaries.filter((s) => s.consecutiveUnpaidMonths > 2 && s.pendingAmount > 0);

  const currentMonthKey = new Date().toISOString().slice(0, 7); // YYYY-MM

  const result: WhatsAppDispatchResult = {
    checkedStudents: summaries.length,
    eligibleOverdueCount: eligible.length,
    sentCount: 0,
    simulatedCount: 0,
    skippedDuplicateCount: 0,
    skippedNoConsentCount: 0,
    failedCount: 0,
    logsCreated: [],
  };

  const dupStmt = db.prepare(
    `SELECT id FROM whatsapp_logs
     WHERE teacher_id = ? AND student_id = ? AND reminder_cycle_key = ? AND status IN ('sent', 'simulated')`
  );
  const dupNoConsentStmt = db.prepare(
    `SELECT id FROM whatsapp_logs
     WHERE teacher_id = ? AND student_id = ? AND reminder_cycle_key = ? AND status = 'skipped_no_consent'`
  );
  const insertLogStmt = db.prepare(
    `INSERT INTO whatsapp_logs (
       teacher_id, student_id, guardian_phone, pending_amount, pending_months,
       reminder_cycle_key, message_text, provider_mode, status, provider_message_id, error_message
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const student of eligible) {
    const cycleKey = `${currentMonthKey}-m${student.consecutiveUnpaidMonths}`;
    const messageText = buildReminderMessage(teacher.institute_name, student);

    if (!student.guardianWhatsappConsent) {
      result.skippedNoConsentCount++;
      if (!dupNoConsentStmt.get(teacherId, student.studentId, cycleKey)) {
        insertLogStmt.run(
          teacherId,
          student.studentId,
          student.guardianPhone,
          student.pendingAmount,
          student.consecutiveUnpaidMonths,
          cycleKey,
          messageText,
          providerMode,
          'skipped_no_consent',
          '',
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

    if (!options.forceResend && dupStmt.get(teacherId, student.studentId, cycleKey)) {
      result.skippedDuplicateCount++;
      continue;
    }

    if (isLiveMeta) {
      const apiRes = await dispatchViaMetaCloudApi({
        phoneNumberId,
        accessToken,
        toPhone: student.guardianPhone,
        messageText,
      });

      if (apiRes.ok) {
        result.sentCount++;
        insertLogStmt.run(
          teacherId,
          student.studentId,
          student.guardianPhone,
          student.pendingAmount,
          student.consecutiveUnpaidMonths,
          cycleKey,
          messageText,
          'meta_cloud_api',
          'sent',
          apiRes.messageId || '',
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
        insertLogStmt.run(
          teacherId,
          student.studentId,
          student.guardianPhone,
          student.pendingAmount,
          student.consecutiveUnpaidMonths,
          cycleKey,
          messageText,
          'meta_cloud_api',
          'failed',
          '',
          apiRes.error || 'Unknown WhatsApp API failure'
        );
        result.logsCreated.push({
          studentCode: student.studentCode,
          studentName: student.fullName,
          status: 'failed',
          providerMode: 'meta_cloud_api',
        });
      }
    } else {
      // Sandbox simulation mode when Meta API credentials aren't configured
      result.simulatedCount++;
      const simId = `sim.wamid.${Date.now()}.${student.studentId}`;
      insertLogStmt.run(
        teacherId,
        student.studentId,
        student.guardianPhone,
        student.pendingAmount,
        student.consecutiveUnpaidMonths,
        cycleKey,
        messageText,
        'sandbox_simulation',
        'simulated',
        simId,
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
    logActivity(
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
  const db = getDb();
  const log = db
    .prepare('SELECT * FROM whatsapp_logs WHERE id = ? AND teacher_id = ?')
    .get(logId, teacherId) as
    | {
        id: number;
        student_id: number;
        guardian_phone: string;
        pending_amount: number;
        pending_months: number;
        reminder_cycle_key: string;
        message_text: string;
        status: string;
      }
    | undefined;

  if (!log) throw new Error('Notification log not found');

  const settings = db
    .prepare('SELECT phone_number_id, access_token FROM whatsapp_settings WHERE teacher_id = ?')
    .get(teacherId) as { phone_number_id: string; access_token: string } | undefined;

  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || settings?.phone_number_id?.trim() || '';
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || settings?.access_token?.trim() || '';

  if (phoneNumberId && accessToken) {
    const apiRes = await dispatchViaMetaCloudApi({
      phoneNumberId,
      accessToken,
      toPhone: log.guardian_phone,
      messageText: log.message_text,
    });

    if (apiRes.ok) {
      db.prepare(
        `UPDATE whatsapp_logs
         SET status = 'sent', provider_mode = 'meta_cloud_api', provider_message_id = ?, error_message = ''
         WHERE id = ?`
      ).run(apiRes.messageId || '', logId);
      return { status: 'sent', providerMode: 'meta_cloud_api' };
    } else {
      db.prepare(`UPDATE whatsapp_logs SET status = 'failed', error_message = ? WHERE id = ?`).run(
        apiRes.error || 'Retry failed',
        logId
      );
      return { status: 'failed', error: apiRes.error };
    }
  }

  db.prepare(
    `UPDATE whatsapp_logs
     SET status = 'simulated', provider_mode = 'sandbox_simulation', provider_message_id = ?, error_message = ''
     WHERE id = ?`
  ).run(`sim.retry.${Date.now()}`, logId);
  return { status: 'simulated', providerMode: 'sandbox_simulation' };
}
