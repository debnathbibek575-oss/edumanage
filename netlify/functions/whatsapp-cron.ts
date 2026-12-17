import { schedule } from '@netlify/functions';
import { runScheduledWhatsAppChecks } from '../../server/index.ts';

// Netlify Scheduled Function: checks overdue student fees across teachers every hour
export const handler = schedule('0 * * * *', async () => {
  try {
    const checkedTeachers = await runScheduledWhatsAppChecks();
    console.log(`[WhatsApp Cron] Evaluated automatic fee reminders for ${checkedTeachers} teacher account(s).`);
    return { statusCode: 200 };
  } catch (err) {
    console.error('[WhatsApp Cron Error]', err);
    return { statusCode: 500 };
  }
});
