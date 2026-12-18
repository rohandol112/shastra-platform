import db from '../config/db';
import type { MediaAssetRecord } from '../types/media';

export type { MediaAssetRecord };

export class MediaRepository {
  async createMediaRecord(data: {
    storageKey: string;
    purpose: 'avatar' | 'problem_image';
    mimeType: string;
    size: number;
    ownerUserId: string;
  }): Promise<MediaAssetRecord> {
    const { rows } = await db.raw(
      `INSERT INTO media_assets (storage_key, purpose, mime_type, size, owner_user_id)
       VALUES (?, ?, ?, ?, ?)
       RETURNING *`,
      [data.storageKey, data.purpose, data.mimeType, data.size, data.ownerUserId]
    );

    return rows[0];
  }

  async getMediaById(id: string): Promise<MediaAssetRecord | null> {
    const { rows } = await db.raw(`SELECT * FROM media_assets WHERE id = ? LIMIT 1`, [id]);
    return rows[0] || null;
  }

  async getOwnerCollegeId(id: string): Promise<string | null | undefined> {
    const { rows } = await db.raw(
      `SELECT u."collegeId"
       FROM media_assets m
       LEFT JOIN users u ON u.id = m.owner_user_id
       WHERE m.id = ?
       LIMIT 1`,
      [id]
    );
    return rows.length > 0 ? (rows[0].collegeId ?? null) : undefined;
  }

  async deleteMediaRecord(id: string): Promise<void> {
    await db.raw(`DELETE FROM media_assets WHERE id = ?`, [id]);
  }

  async isMediaReferenced(id: string): Promise<boolean> {
    const { rows: users } = await db.raw(`SELECT 1 FROM users WHERE avatar_media_id = ? LIMIT 1`, [id]);
    if (users.length > 0) return true;

    const { rows: questions } = await db.raw(`SELECT 1 FROM aptitude_questions WHERE image_media_id = ? LIMIT 1`, [id]);
    if (questions.length > 0) return true;

    const { rows: options } = await db.raw(`SELECT 1 FROM aptitude_options WHERE "imageMediaId" = ? LIMIT 1`, [id]);
    if (options.length > 0) return true;

    return false;
  }

  async updateUserAvatarMediaId(userId: string, newAvatarMediaId: string | null): Promise<void> {
    await db.raw(`UPDATE users SET avatar_media_id = ? WHERE id = ?`, [newAvatarMediaId, userId]);
  }

  async getQuestionReferencingMedia(mediaId: string) {
    const { rows } = await db.raw(`SELECT * FROM aptitude_questions WHERE image_media_id = ? LIMIT 1`, [mediaId]);
    return rows[0] || null;
  }

  async isStudentAuthorizedForQuestionMedia(userId: string, mediaId: string): Promise<boolean> {
    const { rows: attempts } = await db.raw(
      `SELECT 1
       WHERE EXISTS (
         SELECT 1 FROM aptitude_questions q
         JOIN aptitude_test_questions atq ON atq."questionId" = q.id
         JOIN aptitude_attempts att ON att."testId" = atq."testId"
         JOIN aptitude_tests t ON t.id = atq."testId"
         WHERE (q.image_media_id = ? OR EXISTS (
             SELECT 1 FROM aptitude_options o WHERE o."questionId" = q.id AND o."imageMediaId" = ?
           ))
           AND att."userId" = ?
           AND t.status = 'PUBLISHED' AND t."isPublic" = true
           AND (
             att.status IN ('COMPLETED', 'TIMED_OUT')
             OR (att.status = 'IN_PROGRESS'
                 AND att."startedAt" + (t."durationMinutes" * INTERVAL '1 minute') > NOW())
           )
       ) OR EXISTS (
         -- Contest diagrams are limited to questions on this student's frozen paper.
         SELECT 1 FROM aptitude_questions q
         JOIN contest_section_questions csq ON csq."questionId" = q.id
         JOIN contest_section_attempts att ON att."sectionId" = csq."sectionId"
         JOIN contests c ON c.id = att."contestId"
         WHERE (q.image_media_id = ? OR EXISTS (
             SELECT 1 FROM aptitude_options o WHERE o."questionId" = q.id AND o."imageMediaId" = ?
           ))
           AND att."userId" = ?
           AND (att."servedQuestionIds" IS NULL OR q.id = ANY(att."servedQuestionIds"))
           AND (
             att.status IN ('COMPLETED', 'TIMED_OUT')
             OR (att.status = 'IN_PROGRESS'
                 AND (att."expiresAt" IS NULL OR att."expiresAt" > NOW())
                 AND c."endTime" > NOW())
           )
       )
       LIMIT 1`,
      [mediaId, mediaId, userId, mediaId, mediaId, userId]
    );

    return attempts.length > 0;
  }
}

export const mediaRepository = new MediaRepository();
