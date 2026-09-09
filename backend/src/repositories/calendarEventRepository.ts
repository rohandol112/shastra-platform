import db from '../config/db';
import { v4 as uuidv4 } from 'uuid';

export type CalendarEventKind = 'scheduled' | 'action_required';

export interface CalendarEventRow {
  id: string;
  userId: string;
  emailId: string;
  googleEventId: string | null;
  /** 'action_required' rows have no real start time — see `deadline`. */
  eventKind: CalendarEventKind;
  deadline: Date | null;
  actionUrl: string | null;
  summary: string;
  company: string | null;
  eventType: string | null;
  startTime: Date;
  endTime: Date;
  location: string | null;
  meetingLink: string | null;
  description: string | null;
  synced: boolean;
  syncError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateEventData {
  userId: string;
  emailId: string;
  eventKind?: CalendarEventKind;
  deadline?: Date | null;
  actionUrl?: string | null;
  summary: string;
  company?: string | null;
  eventType?: string | null;
  startTime: Date;
  endTime: Date;
  location?: string | null;
  meetingLink?: string | null;
  description?: string | null;
}

export class CalendarEventRepository {
  /** Check if an event already exists for this email. */
  async findByUserAndEmailId(userId: string, emailId: string): Promise<CalendarEventRow | null> {
    const { rows } = await db.raw(
      `SELECT * FROM calendar_events WHERE "userId" = ? AND "emailId" = ? LIMIT 1`,
      [userId, emailId]
    );
    return rows.length > 0 ? rows[0] : null;
  }

  async create(data: CreateEventData): Promise<CalendarEventRow> {
    const id = uuidv4();
    const { rows } = await db.raw(
      `INSERT INTO calendar_events (id, "userId", "emailId", "eventKind", deadline, "actionUrl", summary, company, "eventType", "startTime", "endTime", location, "meetingLink", description)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       RETURNING *`,
      [
        id,
        data.userId,
        data.emailId,
        data.eventKind ?? 'scheduled',
        data.deadline ?? null,
        data.actionUrl ?? null,
        data.summary,
        data.company ?? null,
        data.eventType ?? null,
        data.startTime,
        data.endTime,
        data.location ?? null,
        data.meetingLink ?? null,
        data.description ?? null,
      ]
    );
    return rows[0];
  }

  async markSynced(id: string, googleEventId: string): Promise<void> {
    await db.raw(
      `UPDATE calendar_events SET synced = true, "googleEventId" = ?, "syncError" = NULL, "updatedAt" = NOW() WHERE id = ?`,
      [googleEventId, id]
    );
  }

  async markSyncError(id: string, error: string): Promise<void> {
    await db.raw(
      `UPDATE calendar_events SET "syncError" = ?, "updatedAt" = NOW() WHERE id = ?`,
      [error, id]
    );
  }

  /** Events that have been created in DB but not yet pushed to Google Calendar. */
  async findUnsyncedForUser(userId: string): Promise<CalendarEventRow[]> {
    const { rows } = await db.raw(
      `SELECT ce.*, se."messageId" AS "sourceMessageId"
       FROM calendar_events ce
       JOIN scanned_emails se ON se.id = ce."emailId"
       WHERE ce."userId" = ? AND ce.synced = false
       ORDER BY ce."startTime" ASC`,
      [userId]
    );
    return rows;
  }

  /** Upcoming events (start_time in the future). */
  async findUpcoming(userId: string, limit = 20): Promise<CalendarEventRow[]> {
    const { rows } = await db.raw(
      `SELECT * FROM calendar_events WHERE "userId" = ? AND "startTime" > NOW() ORDER BY "startTime" ASC LIMIT ?`,
      [userId, limit]
    );
    return rows;
  }

  /** Paginated list of all events for a user, with optional filters. */
  async findByUser(
    userId: string,
    opts: { page?: number; limit?: number; synced?: boolean; upcoming?: boolean }
  ): Promise<{ events: CalendarEventRow[]; total: number }> {
    const page = opts.page ?? 1;
    const limit = opts.limit ?? 20;
    const offset = (page - 1) * limit;

    const clauses: string[] = ['"userId" = ?'];
    const bindings: unknown[] = [userId];

    if (opts.synced !== undefined) {
      clauses.push('synced = ?');
      bindings.push(opts.synced);
    }
    if (opts.upcoming) {
      clauses.push('"startTime" > NOW()');
    }

    const where = clauses.join(' AND ');

    const { rows: events } = await db.raw(
      `SELECT * FROM calendar_events WHERE ${where} ORDER BY "startTime" ASC LIMIT ? OFFSET ?`,
      [...bindings, limit, offset] as any[]
    );

    const { rows: countResult } = await db.raw(
      `SELECT COUNT(id)::int AS total FROM calendar_events WHERE ${where}`,
      bindings as any[]
    );

    return { events, total: countResult[0]?.total ?? 0 };
  }

  /** Aggregate stats for a user. */
  async getEventStats(userId: string): Promise<{
    totalEvents: number;
    syncedEvents: number;
    upcomingEvents: number;
    failedSyncs: number;
  }> {
    const { rows } = await db.raw(
      `SELECT
         COUNT(id)::int AS "totalEvents",
         COUNT(id) FILTER (WHERE synced = true)::int AS "syncedEvents",
         COUNT(id) FILTER (WHERE "startTime" > NOW())::int AS "upcomingEvents",
         COUNT(id) FILTER (WHERE "syncError" IS NOT NULL)::int AS "failedSyncs"
       FROM calendar_events
       WHERE "userId" = ?`,
      [userId]
    );
    return rows[0];
  }
}

export default new CalendarEventRepository();
