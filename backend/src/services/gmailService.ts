import { google } from 'googleapis';
import { env } from '../config/env';
import { logger } from '../utils/logger';

interface RawEmail {
  messageId: string;
  threadId: string | null;
  subject: string | null;
  fromEmail: string | null;
  receivedAt: Date | null;
  snippet: string | null;
  bodyText: string | null;
}

/**
 * Gmail encodes part bodies as base64**url** (`-`/`_` instead of `+`/`/`).
 * Decoding those with plain 'base64' silently corrupts bytes.
 */
function decodeBody(data: string): string {
  return Buffer.from(data, 'base64url').toString('utf-8');
}

/** Collapse an HTML part into readable plain text. */
function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t ]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
}

/** Recursively walk MIME parts collecting the first body of a given mime type. */
function findPart(payload: any, mimeType: string): string | null {
  if (!payload) return null;

  if (payload.mimeType === mimeType && payload.body?.data) {
    return decodeBody(payload.body.data);
  }

  if (payload.parts) {
    for (const part of payload.parts) {
      const found = findPart(part, mimeType);
      if (found) return found;
    }
  }

  return null;
}

/**
 * Extract readable body text from a Gmail payload.
 *
 * Recruiter and ATS mail (Greenhouse, Lever, Workday…) is overwhelmingly
 * HTML-only with no text/plain alternative. Returning null for those left both
 * the keyword pre-filter and the AI parser with nothing but the subject line to
 * work with, so real interview invites were routinely dropped.
 */
export function extractBodyText(payload: any): string | null {
  const plain = findPart(payload, 'text/plain');
  if (plain && plain.trim()) return plain.trim();

  const html = findPart(payload, 'text/html');
  if (html) {
    const text = htmlToText(html);
    if (text) return text;
  }

  return null;
}

/**
 * Optional Gmail-side narrowing, used only when GMAIL_SCAN_ALL_MAIL=false.
 * Cheaper than scanning everything, but it misses invites phrased unusually —
 * which is why full-mailbox scanning is the default.
 */
const RELEVANCE_QUERY = [
  'interview',
  'assessment',
  '"online assessment"',
  '"coding challenge"',
  '"coding test"',
  '"technical round"',
  '"phone screen"',
  '"take home"',
  'recruiter',
  'hiring',
  'shortlisted',
  'hackerrank',
  'hackerearth',
  'codility',
  'codesignal',
  'hirevue',
  'karat',
  'greenhouse',
  'lever.co',
  'workday',
  'ashbyhq',
  'smartrecruiters',
].join(' OR ');

/** Gmail caps a single messages.list page at 500 regardless of what we ask for. */
const MAX_PAGE_SIZE = 500;

/**
 * Build the Gmail search query for a scan.
 *
 * Gmail search excludes Spam and Trash *by default* — `in:anywhere` is the only
 * way to see them, so "scan everything" genuinely requires opting in.
 */
export function buildScanQuery(options: {
  days: number;
  scanAllMail: boolean;
  includeSpam: boolean;
}): string {
  const parts = [`newer_than:${options.days}d`];
  if (options.includeSpam) parts.push('in:anywhere');
  if (!options.scanAllMail) parts.push(`(${RELEVANCE_QUERY})`);
  return parts.join(' ');
}

export const gmailService = {
  /**
   * Fetch messages from Gmail for a scan window.
   *
   * By default this pulls **every** message in the window — Spam and Trash
   * included — and every message returned here is persisted by the caller. The
   * interview/assessment decision is made afterwards by the pre-filter, so the
   * `scanned_emails` table is a complete record of what was looked at, not just
   * what matched.
   *
   * @param accessToken  Fresh Google access token
   * @param maxResults   Hard cap on messages returned across all pages
   * @param days         How far back to look
   */
  async fetchRecentEmails(
    accessToken: string,
    maxResults = env.gmailMaxResultsPerScan,
    days = env.gmailScanDays,
  ): Promise<RawEmail[]> {
    const auth = new google.auth.OAuth2();
    auth.setCredentials({ access_token: accessToken });
    const gmail = google.gmail({ version: 'v1', auth });

    const q = buildScanQuery({
      days,
      scanAllMail: env.gmailScanAllMail,
      includeSpam: env.gmailIncludeSpam,
    });

    // Walk pages until the cap is reached. A single list call returns at most
    // 500 ids, so without paging any maxResults above that was silently ignored.
    const messageRefs: { id?: string | null }[] = [];
    let pageToken: string | undefined;

    do {
      const remaining = maxResults - messageRefs.length;
      const listRes = await gmail.users.messages.list({
        userId: 'me',
        q,
        maxResults: Math.min(remaining, MAX_PAGE_SIZE),
        pageToken,
      });

      messageRefs.push(...(listRes.data.messages ?? []));
      pageToken = listRes.data.nextPageToken ?? undefined;
    } while (pageToken && messageRefs.length < maxResults);

    if (messageRefs.length === 0) return [];

    logger.info({ q, found: messageRefs.length }, 'Gmail scan: fetching message bodies');

    const results: RawEmail[] = [];

    // Batched to stay well inside Gmail's per-user rate limit while still
    // fetching a few hundred bodies in reasonable time.
    const batchSize = 10;
    for (let i = 0; i < messageRefs.length; i += batchSize) {
      const batch = messageRefs.slice(i, i + batchSize);
      const batchResults = await Promise.all(
        batch.map(async (ref) => {
          try {
            const msgRes = await gmail.users.messages.get({
              userId: 'me',
              id: ref.id!,
              format: 'full',
            });

            const msg = msgRes.data;
            const headers = msg.payload?.headers ?? [];

            const subject = headerValue(headers, 'Subject');
            const from = headerValue(headers, 'From');
            const dateStr = headerValue(headers, 'Date');
            const bodyText = extractBodyText(msg.payload);

            // internalDate (epoch ms) is authoritative; the Date header is
            // user-supplied and can be malformed or missing entirely.
            const receivedAt = msg.internalDate
              ? new Date(Number(msg.internalDate))
              : parseDateHeader(dateStr);

            return {
              messageId: msg.id!,
              threadId: msg.threadId ?? null,
              subject,
              fromEmail: from,
              receivedAt,
              snippet: msg.snippet ?? null,
              bodyText,
            } satisfies RawEmail;
          } catch (err) {
            logger.warn({ err, messageId: ref.id }, 'Failed to fetch single Gmail message');
            return null;
          }
        })
      );

      for (const r of batchResults) {
        if (r) results.push(r);
      }
    }

    return results;
  },
};

function headerValue(headers: any[], name: string): string | null {
  const h = headers?.find((h: any) => h.name?.toLowerCase() === name.toLowerCase());
  return h?.value ?? null;
}

/** An unparseable Date header must yield null, not an Invalid Date the DB rejects. */
function parseDateHeader(value: string | null): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
