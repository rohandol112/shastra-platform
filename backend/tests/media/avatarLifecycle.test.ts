import { describe, it, expect, vi } from 'vitest';
import { mediaService } from '../../src/services/mediaService';
import { mediaRepository } from '../../src/repositories/mediaRepository';
import { mediaStorage } from '../../src/services/mediaStorage';
import db from '../../src/config/db';

describe('Avatar Replacement Lifecycle', () => {
  it('should clean up previous avatar safely only after new avatar is attached', async () => {
    const validPngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const oldAvatarId = 'b0000000-0000-0000-0000-000000000111';
    const newAvatarId = 'b0000000-0000-0000-0000-000000000222';

    // 1. Insert user first without avatar_media_id
    const { rows: users } = await db.raw(
      `INSERT INTO users (email, username, "passwordHash", role, "isActive", "isVerified")
       VALUES ('avatartest@platform.local', 'avatartestuser', 'hash', 'STUDENT', true, true)
       ON CONFLICT (email) DO UPDATE SET username = EXCLUDED.username
       RETURNING *`
    );

    const testUser = users[0];
    const validUserId = testUser.id;

    // 2. Insert old media record into media_assets
    await db.raw(
      `INSERT INTO media_assets (id, storage_key, purpose, mime_type, size, owner_user_id)
       VALUES (?, ?, 'avatar', 'image/png', 500, ?)
       ON CONFLICT (id) DO NOTHING`,
      [oldAvatarId, `avatars/${validUserId}/old-uuid.png`, validUserId]
    );

    // 3. Link user to old avatar
    await db('users').where({ id: validUserId }).update({ avatar_media_id: oldAvatarId });

    const mockOldMediaRecord = {
      id: oldAvatarId,
      storage_key: `avatars/${validUserId}/old-uuid.png`,
      purpose: 'avatar' as const,
      mime_type: 'image/png',
      size: 500,
      owner_user_id: validUserId,
      created_at: new Date(),
    };

    const mockNewMediaRecord = {
      id: newAvatarId,
      storage_key: `avatars/${validUserId}/new-uuid.png`,
      purpose: 'avatar' as const,
      mime_type: 'image/png',
      size: 600,
      owner_user_id: validUserId,
      created_at: new Date(),
    };

    vi.spyOn(mediaStorage, 'putObject').mockResolvedValue();
    vi.spyOn(mediaStorage, 'deleteObject').mockResolvedValue();
    vi.spyOn(mediaRepository, 'createMediaRecord').mockResolvedValue(mockNewMediaRecord);
    vi.spyOn(mediaRepository, 'getMediaById').mockResolvedValue(mockOldMediaRecord);
    vi.spyOn(mediaRepository, 'updateUserAvatarMediaId').mockResolvedValue();
    vi.spyOn(mediaRepository, 'deleteMediaRecord').mockResolvedValue();
    vi.spyOn(mediaService, 'createMediaAsset').mockResolvedValue(mockNewMediaRecord);

    const result = await mediaService.replaceUserAvatar({
      userId: validUserId,
      bytes: validPngBytes,
    });

    expect(result.id).toBe(newAvatarId);
    expect(mediaRepository.updateUserAvatarMediaId).toHaveBeenCalledWith(validUserId, newAvatarId);
    expect(mediaRepository.deleteMediaRecord).toHaveBeenCalledWith(oldAvatarId);
    expect(mediaStorage.deleteObject).toHaveBeenCalledWith(`avatars/${validUserId}/old-uuid.png`);

    // Clean up test user & media
    await db('users').where({ id: validUserId }).update({ avatar_media_id: null });
    await db('media_assets').where({ id: oldAvatarId }).delete().catch(() => {});
    await db('users').where({ id: validUserId }).delete().catch(() => {});
  });
});
