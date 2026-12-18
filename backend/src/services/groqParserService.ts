import Groq from 'groq-sdk';
import { env } from '../config/env';
import { logger } from '../utils/logger';

const SYSTEM_PROMPT = `You are an assistant that extracts interview or assessment details from an email.
Extract the following fields. If a field cannot be determined from the email, return null for that field.

There are two kinds of email:
- "scheduled": the email states a specific date and time for the event.
- "action_required": the candidate has been shortlisted/invited but MUST go and
  pick a slot themselves. There is no fixed time yet. Set startDateTime to null,
  put the booking/scheduling URL in actionUrl, and put any stated cut-off
  ("apply by", "book before", "expires on") in deadline.

Return ONLY valid JSON (no markdown fences, no explanation) with these exact fields:
{
  "kind": "scheduled | action_required",
  "company": "string — company name",
  "eventType": "interview | oa | phone_screen | onsite | virtual_onsite | take_home | other",
  "startDateTime": "string — ISO 8601 with timezone (e.g. 2025-04-15T14:00:00-05:00) or null. null when kind is action_required",
  "endDateTime": "string — ISO 8601 with timezone, or null if unknown",
  "durationMinutes": "number or null",
  "location": "string or null — physical address, or 'Remote'",
  "meetingLink": "string or null — Zoom/Google Meet/Teams URL",
  "deadline": "string — ISO 8601, the last moment the candidate may book, or null",
  "actionUrl": "string or null — the URL where the candidate books their slot",
  "interviewerName": "string or null",
  "additionalNotes": "string or null — any important instructions (dress code, ID required, etc.)",
  "confidence": "number 0.0 to 1.0 — how confident you are this email is a genuine, individual interview/assessment communication. Mass job-board marketing ('you match 20 jobs', 'recruiters viewed your profile') is NOT genuine — give it a confidence below 0.3"
}

If the email states a date/time without a timezone, do NOT invent one — return it
as a local ISO string with no offset (e.g. 2026-07-28T18:00:00).`;

export interface GroqParsedEvent {
  kind?: 'scheduled' | 'action_required';
  company: string | null;
  eventType: string | null;
  startDateTime: string | null;
  endDateTime: string | null;
  durationMinutes: number | null;
  location: string | null;
  meetingLink: string | null;
  deadline?: string | null;
  actionUrl?: string | null;
  interviewerName: string | null;
  additionalNotes: string | null;
  confidence: number;
}

export interface GroqParseResult {
  eventData: GroqParsedEvent | null;
  tokensUsed: number;
}

let groqClient: Groq | null = null;

function getGroqClient(): Groq {
  if (!groqClient) {
    // Fail with something actionable. Constructing the SDK with an empty key
    // surfaces later as an opaque 401 attributed to the email being parsed.
    if (!env.groqApiKey) {
      throw new Error('GROQ_API_KEY is not configured; cannot extract event details from emails.');
    }
    groqClient = new Groq({ apiKey: env.groqApiKey });
  }
  return groqClient;
}

/** Truncate body to limit token usage. Most scheduling info is in the first few paragraphs. */
const MAX_BODY_CHARS = 3000;

export const groqParserService = {
  /**
   * Parse a single email with Groq AI and return structured event data.
   * Returns null eventData if confidence < 0.5 (not a real scheduled event).
   */
  async parseEmail(email: {
    subject: string | null;
    fromEmail: string | null;
    bodyText: string | null;
  }): Promise<GroqParseResult> {
    const groq = getGroqClient();

    const truncatedBody = (email.bodyText ?? '').slice(0, MAX_BODY_CHARS);

    const userMessage = [
      `Email subject: ${email.subject ?? '(no subject)'}`,
      `From: ${email.fromEmail ?? '(unknown)'}`,
      `Body:\n${truncatedBody}`,
    ].join('\n');

    const response = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userMessage },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.1,
      max_tokens: 512,
    });

    const tokensUsed = response.usage?.total_tokens ?? 0;
    const rawContent = response.choices[0]?.message?.content ?? '';

    let parsed: GroqParsedEvent;
    try {
      parsed = JSON.parse(rawContent);
    } catch {
      logger.warn({ rawContent }, 'Groq returned invalid JSON');
      return { eventData: null, tokensUsed };
    }

    // Discard low-confidence extractions
    if (typeof parsed.confidence !== 'number' || parsed.confidence < 0.5) {
      logger.info({ confidence: parsed.confidence, subject: email.subject }, 'Groq extraction below confidence threshold');
      return { eventData: null, tokensUsed };
    }

    return { eventData: parsed, tokensUsed };
  },
};
