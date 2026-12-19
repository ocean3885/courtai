import { query } from './db';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let ensuredReplyEmailColumn = false;

export async function ensureInquiryReplyEmailColumn(): Promise<void> {
  if (ensuredReplyEmailColumn) return;
  try {
    await query('ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS reply_email TEXT');
    ensuredReplyEmailColumn = true;
  } catch (error) {
    // If column already exists (e.g., restricted ALTER privilege), verify via information_schema.
    const existing = await query(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND table_name = 'inquiries'
         AND column_name = 'reply_email'`,
    );
    if (existing.rowCount && existing.rowCount > 0) {
      ensuredReplyEmailColumn = true;
      return;
    }
    throw error;
  }
}

export function isValidReplyEmail(value: string): boolean {
  return value.length <= 254 && EMAIL_RE.test(value);
}
