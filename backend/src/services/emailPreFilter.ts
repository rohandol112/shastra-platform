/**
 * Zero-cost heuristic pre-filter that decides whether an email is worth
 * sending to Groq for structured extraction.
 *
 * Returns `true`  → send to Groq (interview/OA-relevant)
 * Returns `false` → skip (save tokens)
 *
 * This is the *only* gate in front of a paid API call, and since scanning now
 * covers the whole mailbox — Promotions, Spam and Trash included — it sees far
 * more adversarial input than a keyword-narrowed inbox did. It is therefore
 * built to be precise rather than merely generous:
 *
 *  1. A trusted ATS/recruiting sender domain passes immediately.
 *  2. An unambiguous phrase ("technical round", "online assessment") passes
 *     immediately.
 *  3. Anything else must clear a higher bar: two distinct *job-context* terms
 *     AND a scheduling or date/time signal AND not look like bulk marketing.
 *
 * Matching is word-boundary based, never substring. The previous substring
 * approach treated "OA" as a strong signal, so "cocoa", "whoa", "Goa" and
 * "quinoa" all passed as interview invitations.
 */

// ── Tier 1: Unambiguous phrases — any one match is decisive ─────────
const STRONG_TERMS = [
  'interview scheduled',
  'interview invitation',
  'interview confirmation',
  'interview link',
  'schedule your interview',
  'online assessment',
  'coding assessment',
  'coding challenge',
  'coding test',
  'technical round',
  'technical interview',
  'phone screen',
  'phone interview',
  'onsite interview',
  'virtual onsite',
  'take home assignment',
  'take-home assignment',
  'assessment link',
  'oa link',
  'oa invitation',
  // "You're shortlisted — pick a slot": no fixed time, so these used to fall
  // through the whole pipeline and produce nothing.
  'select your slot',
  'select your preferred slot',
  'choose your slot',
  'book your slot',
  'book a slot',
  'slot booking',
  'schedule your interview',
  'book your interview',
  'self-schedule',
  'self schedule',
  'confirm your availability',
  'share your availability',
  'let us know your availability',
  'your availability for',
  'hackerrank',
  'hackerearth',
  'codility',
  'codesignal',
  'hirevue',
  'coderpad',
  'triplebyte',
  'karat interview',
  // "OA" only as a standalone word — the \b wrapper applied below is what keeps
  // this from matching inside ordinary words.
  'oa',
];

// ── Tier 2: Job-context terms — need TWO distinct hits ──────────────
// Deliberately excludes generic promo bait ("offer", "congratulations",
// "selected", "opportunity", "exclusive"), which marketing mail is full of.
const JOB_CONTEXT_TERMS = [
  'interview',
  'interviewer',
  'recruiter',
  'recruiting',
  'recruitment',
  'hiring',
  'hiring manager',
  'candidate',
  'candidature',
  'shortlisted',
  'assessment',
  'job application',
  'your application',
  'applied for',
  'talent acquisition',
  'resume',
  'curriculum vitae',
  'screening call',
  'screening round',
  'screening interview',
];

// ── Tier 2 corroboration: it has to actually be *scheduling* something ──
const SCHEDULING_TERMS = [
  'schedule',
  'scheduled',
  'scheduling',
  'reschedule',
  'availability',
  'available slot',
  'time slot',
  'book a time',
  'calendar invite',
  'zoom',
  'google meet',
  'microsoft teams',
  'teams meeting',
  'webex',
  'meeting link',
  'join the call',
  'pick a time',
  'choose a time',
  'select a time',
  'time that works',
];

/**
 * Self-service booking pages. Distinct from MEETING_LINK: these are where a
 * candidate *picks* a time, so they're the defining signal of the
 * "shortlisted, now go book a slot" email, which has no time in it at all.
 */
const BOOKING_LINK_PATTERNS: RegExp[] = [
  /calendly\.com/i,
  /savvycal\.com/i,
  /cal\.com\//i,
  /hirevue\.com/i,
  /karat\.com/i,
  /goodtime\.io/i,
  /modernloop/i,
  /https?:\/\/[^\s<>"')]*\/(schedule|scheduling|book|booking|slot|slots|self-schedule)\b/i,
];

/**
 * A video-call link is strong corroboration: promotional mail effectively never
 * contains one, and a genuine invite almost always does.
 */
const MEETING_LINK_PATTERNS: RegExp[] = [
  /meet\.google\.com/i,
  /\bzoom\.us\//i,
  /teams\.microsoft\.com/i,
  /teams\.live\.com/i,
  /\bwebex\.com/i,
  /whereby\.com/i,
  /meet\.jit\.si/i,
  /\bgoogle\.com\/meet/i,
];

/** A concrete date or clock time — a real invite essentially always has one. */
const DATE_TIME_PATTERNS: RegExp[] = [
  /\b\d{1,2}:\d{2}\s*(am|pm)?\b/i,                        // 15:00, 3:00 PM
  /\b\d{1,2}\s*(am|pm)\b/i,                                // 3 PM
  /\b\d{4}-\d{2}-\d{2}\b/,                                 // 2026-08-04
  /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/,                     // 04/08/2026
  /\b(mon|tues|wednes|thurs|fri|satur|sun)day\b/i,
  /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b/i,   // Aug 4
  /\b\d{1,2}(st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i, // 4 Aug
  /\btomorrow\b/i,
];

// ── Bulk-marketing / transactional tells ────────────────────────────
// These veto the *weak* tier only. Genuine ATS mail carries an unsubscribe
// footer too, so they must never override Tier 1.
const PROMO_TERMS = [
  'unsubscribe',
  'view in browser',
  'view this email in your browser',
  'manage preferences',
  'no longer wish to receive',
  'promotional',
  'newsletter',
  'limited time',
  'act now',
  'shop now',
  'buy now',
  'order confirmation',
  'your order',
  'has shipped',
  'out for delivery',
  'invoice',
  'receipt',
  'loan',
  'credit card',
  'casino',
  'lottery',
  'coupon',
  'discount',
  'sale',
  'off your next',
];

/**
 * Bulk job-board marketing — a HARD veto, checked before everything else.
 *
 * Job portals blast templated mail that is worded exactly like a real
 * shortlisting ("You've been shortlisted!", "Recruiters are looking for you")
 * but is pure advertising. It clears every keyword tier, so without an explicit
 * veto each blast becomes a paid Groq call that can only ever return null.
 *
 * These phrases are aggregate/broadcast framing — plural jobs, profile
 * marketing, alert subscriptions. A genuine one-to-one invitation about a single
 * role does not talk this way, which is what keeps the veto from eating real mail.
 */
const JOB_MARKETING_PATTERNS: RegExp[] = [
  // Aggregate counts: "shortlisted for 12 jobs", "23 new jobs", "5 recruiters"
  /\b\d+\s*\+?\s*(new\s+)?(jobs?|openings?|vacanc(y|ies)|recruiters?|companies|employers?)\b/i,
  /\bshortlisted\s+for\s+\d+\b/i,

  // Alert / recommendation subscriptions
  /\bjob\s+alerts?\b/i,
  /\b(recommended|suggested|matching|similar)\s+jobs?\b/i,
  /\bjobs?\s+(for you|you may|matching|recommended|near you)\b/i,
  /\bmatching\s+your\s+(profile|search|preferences)\b/i,
  /\bbased\s+on\s+your\s+(profile|search|recent searches)\b/i,
  /\bnew\s+jobs?\s+(posted|added|in)\b/i,

  // Profile marketing / upsell
  /\brecruiters?\s+(are\s+)?(viewed|viewing|looking|searching|interested)\b/i,
  /\b(profile|resume|cv)\s+(views?|visibility|score|completion|strength)\b/i,
  /\b(boost|upgrade|improve|complete)\s+your\s+(profile|resume|cv|visibility)\b/i,
  /\b(premium|pro)\s+(membership|subscription|plan)\b/i,
  /\bresume\s+(writing|services|builder)\b/i,
  /\bfree\s+(resume|profile|career)\b/i,

  // Selling interview *preparation* rather than offering an interview. These
  // quote "technical interview" verbatim, which is a Tier-1 phrase, so without
  // an explicit veto every coaching advert became a paid Groq call.
  /\benroll\s+(now|in|today)\b/i,
  /\b(interview|coding|placement)\s+(preparation|prep)\b/i,
  /\bace\s+(your|the)\s+/i,
  /\bcrack\s+(the|your)\s+(interview|coding|placement)\b/i,
  /\b(bootcamp|masterclass|course fee|training program)\b/i,
  /\blimited\s+time\s+(discount|offer|deal)\b/i,
  /\b(buy|order|subscribe)\s+now\b/i,
  /\b\d+%\s*(off|discount)\b/i,

  // Digests and newsletters. A hard veto rather than a Tier-2 penalty because
  // coding-practice and Q&A digests (LeetCode, Codeforces, Quora) discuss
  // "coding challenges" and "interview rounds" as their subject matter — they
  // trip the strongest phrase tier while never containing an actual invitation.
  /\b(weekly|daily|monthly)\s+(digest|roundup|recap|newsletter)\b/i,
  /\byour\s+digest\s+for\b/i,
  /\bthis\s+week\s+(in|at|on)\b/i,
  /\bnewsletter\b/i,
  /\btop\s+(stories|posts|questions|picks)\b/i,
  /\bissue\s+#\d+/i,
  /\bview\s+this\s+email\s+in\s+your\s+browser\b/i,

  // Broadcast calls to action
  /\bapply\s+now\s+to\b/i,
  /\bview\s+(all\s+)?(jobs?|openings?)\b/i,
  /\bexplore\s+(jobs?|opportunities|openings?)\b/i,
  /\bunsubscribe\s+from\s+(job|these)\s+alerts?\b/i,
  /\bhiring\s+challenge\b/i,
];

// Portals whose mail is overwhelmingly bulk marketing. Not an outright block —
// they do relay genuine recruiter messages — but their mail must show real
// one-to-one interview evidence rather than coasting on keywords alone.
const JOB_PORTAL_DOMAINS = [
  'naukri.com',
  'indeed.com',
  'monster.com',
  'monsterindia.com',
  'shine.com',
  'timesjobs.com',
  'foundit.in',
  'glassdoor.com',
  'internshala.com',
  'apna.co',
  'jobsforher.com',
  'freshersworld.com',
  'linkedin.com',
];

// ── Known recruiter / ATS domains — instantly trusted ───────────────
const RECRUITER_DOMAINS = [
  'greenhouse.io',
  'lever.co',
  'icims.com',
  'workday.com',
  'myworkdayjobs.com',
  'smartrecruiters.com',
  'ashbyhq.com',
  'breezy.hr',
  'bamboohr.com',
  'jobvite.com',
  'recruitee.com',
  'rippling.com',
  'wellfound.com',
  'angel.co',
  'hired.com',
  'triplebyte.com',
  'interviewing.io',
  'hackerrank.com',
  'hackerearth.com',
  'codility.com',
  'codesignal.com',
  'hirevue.com',
  'karat.com',
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Compile terms into word-boundary regexes.
 *
 * `\b` is meaningless next to a non-word character, so a boundary is only
 * applied on an edge where the term itself starts/ends with a word character.
 */
function compile(terms: string[], { plural = false } = {}): RegExp[] {
  return terms.map((term) => {
    const escaped = escapeRegExp(term);
    const left = /^\w/.test(term) ? '\\b' : '';
    // Tolerate a trailing plural ("recruiters", "candidates") where it's safe.
    // Not applied to the strong list, whose entries — notably "oa" — must stay exact.
    const right = /\w$/.test(term) ? (plural ? 's?\\b' : '\\b') : '';
    return new RegExp(`${left}${escaped}${right}`, 'i');
  });
}

/**
 * "role" and "position" as *job* words, not as ordinary English.
 *
 * Bare `\brole\b` looked attractive — real mail says "the backend role", "this
 * SDE-1 position" — but prose uses both constantly ("Anthropic's position",
 * "the role of AI"), and an AI newsletter scored 3 on the strength of one such
 * word. Requiring a job-shaped qualifier keeps the recall without the noise.
 */
const JOB_ROLE_PATTERNS: RegExp[] = [
  /\b(?:for|to|about|regarding)\s+(?:the\s+|this\s+|a\s+|an\s+|your\s+)?[\w\s.,()/-]{0,30}?\b(?:role|position|opening)\b/i,
  // "the backend role", "your SDE-1 position" — a determiner plus a descriptor.
  // The descriptor is required, so bare "the position" (ordinary prose) is out.
  /\b(?:the|this|your|our)\s+[\w-]+\s+(?:role|position|opening)\b/i,
  /\b(?:role|position)\s*[:\-]\s*\w/i,
  /\b(?:role|position)\s+(?:of|at|with)\s+[A-Z]/,
  /\b(?:job|work)\s+(?:role|position)\b/i,
  /\b(?:applied|application|interview|hiring|candidate)\b[\s\S]{0,60}\b(?:role|position)\b/i,
  /\b(?:role|position)\b[\s\S]{0,60}\b(?:applied|application|interview|hiring|candidate)\b/i,
];

const STRONG_PATTERNS = compile(STRONG_TERMS);
const JOB_CONTEXT_PATTERNS = [
  ...compile(JOB_CONTEXT_TERMS, { plural: true }),
  ...JOB_ROLE_PATTERNS,
];
const SCHEDULING_PATTERNS = compile(SCHEDULING_TERMS, { plural: true });
const PROMO_PATTERNS = compile(PROMO_TERMS, { plural: true });

/** Count how many distinct patterns match — not how many times they match. */
function countMatches(patterns: RegExp[], text: string, stopAt = Number.MAX_SAFE_INTEGER): number {
  let hits = 0;
  for (const pattern of patterns) {
    if (pattern.test(text)) {
      hits++;
      if (hits >= stopAt) return hits;
    }
  }
  return hits;
}

function matchesAny(patterns: RegExp[], text: string): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

/** The literal text each pattern matched — for explain()/triage. */
function matchedTerms(patterns: RegExp[], text: string, limit = 6): string[] {
  const out: string[] = [];
  for (const pattern of patterns) {
    const m = text.match(pattern);
    if (m) {
      out.push(m[0].replace(/\s+/g, ' ').trim());
      if (out.length >= limit) break;
    }
  }
  return out;
}

export interface PreFilterExplanation {
  relevant: boolean;
  reason: string;
  signals: {
    trustedAts: boolean;
    jobPortal: boolean;
    marketing: string[];
    strong: string[];
    jobContext: string[];
    scheduling: string[];
    dateTime: string[];
    meetingLink: string[];
    bookingLink: string[];
    promo: string[];
  };
  score: number;
}

/**
 * Extract the domain from a "From" header value like:
 *   "Jane Doe <jane@greenhouse.io>"  →  "greenhouse.io"
 *   "noreply@lever.co"               →  "lever.co"
 */
function extractDomain(fromHeader: string): string | null {
  const match = fromHeader.match(/@([^\s>]+)/);
  return match ? match[1].toLowerCase().replace(/[.,;>]+$/, '') : null;
}

function domainMatches(from: string | null, list: string[]): boolean {
  if (!from) return false;
  const domain = extractDomain(from);
  if (!domain) return false;
  return list.some((d) => domain === d || domain.endsWith(`.${d}`));
}

function isRecruiterDomain(from: string | null): boolean {
  return domainMatches(from, RECRUITER_DOMAINS);
}

function isJobPortalDomain(from: string | null): boolean {
  return domainMatches(from, JOB_PORTAL_DOMAINS);
}

/**
 * Evidence that this is a real, individual interview — not a broadcast.
 * Used to rescue genuine recruiter mail relayed through a job portal.
 */
function hasIndividualInterviewEvidence(text: string): boolean {
  const hasWhen = matchesAny(DATE_TIME_PATTERNS, text);
  const hasLink = matchesAny(MEETING_LINK_PATTERNS, text);
  const hasScheduling = matchesAny(SCHEDULING_PATTERNS, text);
  return (hasWhen && (hasLink || hasScheduling)) || hasLink;
}

export const emailPreFilter = {
  /**
   * Decide if an email is relevant (interview/OA) without any AI cost.
   *
   * @param subject  Email subject line
   * @param from     Email "From" header
   * @param body     Plain-text body
   * @returns true if the email should be sent to Groq for extraction
   */
  isRelevant(subject: string | null, from: string | null, body: string | null): boolean {
    return this.explain(subject, from, body).relevant;
  },

  /**
   * Same decision as isRelevant, with the evidence behind it.
   *
   * Exists because "why did this email cost me tokens?" (or "why was my
   * interview missed?") is otherwise unanswerable without re-deriving the rules
   * by hand against a 4000-character body.
   */
  explain(subject: string | null, from: string | null, body: string | null): PreFilterExplanation {
    const subjectText = subject ?? '';
    // Long marketing footers dilute the signal and cost time to scan; the
    // scheduling details of a real invite are always near the top.
    const bodyText = (body ?? '').slice(0, 4000);
    const combined = `${subjectText}\n${bodyText}`;

    const fromJobPortal = isJobPortalDomain(from);
    const trustedAts = isRecruiterDomain(from);

    // The marketing scan alone also reads the From header: a sender styled
    // "Acme Weekly Digest" or "... Newsletter" announces what it is there and
    // often nowhere else in the body.
    const withSender = `${from ?? ''}\n${combined}`;

    const signals = {
      trustedAts,
      jobPortal: fromJobPortal,
      marketing: matchedTerms(JOB_MARKETING_PATTERNS, withSender),
      strong: matchedTerms(STRONG_PATTERNS, combined),
      jobContext: matchedTerms(JOB_CONTEXT_PATTERNS, combined),
      scheduling: matchedTerms(SCHEDULING_PATTERNS, combined),
      dateTime: matchedTerms(DATE_TIME_PATTERNS, combined),
      meetingLink: matchedTerms(MEETING_LINK_PATTERNS, combined),
      bookingLink: matchedTerms(BOOKING_LINK_PATTERNS, combined),
      promo: matchedTerms(PROMO_PATTERNS, combined),
    };

    const done = (relevant: boolean, reason: string, score = 0): PreFilterExplanation => ({
      relevant, reason, signals, score,
    });

    // ── Tier 0: bulk job-board marketing — hard veto ──────────────
    //
    // Deliberately ahead of the strong-phrase tier. A promotional blast reading
    // "You've been shortlisted — book your slot now!" matches Tier 1 outright,
    // and every one of those is a paid Groq call that can only ever come back
    // empty. Trusted ATS senders are exempt: they never send this.
    if (!trustedAts && signals.marketing.length > 0) {
      return done(false, `bulk marketing: ${signals.marketing[0]}`);
    }

    // A portal *can* relay a real recruiter message, so rather than blocking the
    // domain outright, require evidence of an actual individual interview.
    if (fromJobPortal && !hasIndividualInterviewEvidence(combined)) {
      return done(false, 'job-portal sender without individual interview evidence');
    }

    // ── Tier 1a: trusted sender ───────────────────────────────────
    if (trustedAts) return done(true, 'trusted ATS sender');

    // ── Tier 1b: unambiguous phrase ───────────────────────────────
    if (signals.strong.length > 0) return done(true, `strong phrase: ${signals.strong[0]}`);

    // ── Tier 2: corroborating evidence, scored ────────────────────
    //
    // A flat "two job-context terms" rule was too blunt: a perfectly ordinary
    // invite — "Your interview is scheduled on 28-07-2026 at 6:00 PM, link
    // https://meet.google.com/…" — carries only ONE job term and was dropped,
    // even though the date, the meeting link and the word "scheduled" around it
    // make it unambiguous. Weighing those signals together catches it while
    // still starving marketing mail, which has none of them.
    const jobHits = Math.min(signals.jobContext.length, 2);

    // At least one job-context term is mandatory — no amount of dates and links
    // makes a dentist appointment an interview.
    if (jobHits === 0) return done(false, 'no job-context terms');

    let score = jobHits;                                                  // 1-2
    if (signals.meetingLink.length > 0) score += 1;
    if (signals.bookingLink.length > 0) score += 1;
    if (signals.dateTime.length > 0) score += 1;
    if (signals.scheduling.length > 0) score += 1;

    if (score < 3) return done(false, `score ${score} < 3`, score);

    // Two or more bulk-marketing tells outweigh circumstantial job wording.
    // One alone is not enough: real ATS mail legitimately has "unsubscribe".
    if (signals.promo.length >= 2) {
      return done(false, `promotional tells: ${signals.promo.slice(0, 2).join(', ')}`, score);
    }

    return done(true, `score ${score} >= 3`, score);
  },
};
