import { mediaStorage } from './mediaStorage';
import { validateImage, createMediaStorageKey, ValidatedImage } from './imageValidation';
import { mediaRepository } from '../repositories/mediaRepository';
import type { MediaAssetRecord } from '../repositories/mediaRepository';
import { logger } from '../utils/logger';
import db from '../config/db';

export class MediaService {
  async createMediaAsset(input: {
    bytes: Uint8Array;
    purpose: 'avatar' | 'problem_image';
    ownerUserId: string;
  }): Promise<MediaAssetRecord> {
    // 1. Validate bytes and 200 KB limit
    const validated: ValidatedImage = await validateImage(input.bytes);

    // 2. Generate random server-side storage key
    const storageKey = createMediaStorageKey({
      purpose: input.purpose,
      ownerUserId: input.ownerUserId,
      extension: validated.extension,
    });

    // 3. Upload to S3 / MinIO / Cloudflare R2
    try {
      await mediaStorage.putObject({
        key: storageKey,
        body: validated.bytes,
        contentType: validated.mimeType,
      });
    } catch (err: any) {
      logger.error('Failed to put object in media storage: ' + err.message);
      throw new Error(`Storage upload failed: ${err.message}`);
    }

    // 4. Create database record; if DB creation fails, cleanup storage object
    try {
      const record = await mediaRepository.createMediaRecord({
        storageKey,
        purpose: input.purpose,
        mimeType: validated.mimeType,
        size: validated.size,
        ownerUserId: input.ownerUserId,
      });
      return record;
    } catch (err: any) {
      logger.error(
        { storageKey, operation: 'createMediaAsset', error: err.message },
        'Failed to create media database record, performing cleanup'
      );
      await mediaStorage.deleteObject(storageKey).catch((s3Err) => {
        logger.error(
          { storageKey, operation: 'createMediaAsset_cleanup', error: s3Err.message },
          'Failed to cleanup S3 object after DB insert error'
        );
      });
      throw err;
    }
  }

  async replaceUserAvatar(input: {
    userId: string;
    bytes: Uint8Array;
  }): Promise<MediaAssetRecord> {
    // 1. Fetch current user to find existing avatar_media_id
    const user = await db('users').where({ id: input.userId }).first();
    if (!user) {
      throw new Error('User not found');
    }

    const previousAvatarMediaId = user.avatar_media_id || null;
    let previousRecord: MediaAssetRecord | null = null;
    if (previousAvatarMediaId) {
      previousRecord = await mediaRepository.getMediaById(previousAvatarMediaId);
    }

    // 2. Upload and create new media asset
    const newMediaAsset = await this.createMediaAsset({
      bytes: input.bytes,
      purpose: 'avatar',
      ownerUserId: input.userId,
    });

    // 3. Update user's avatar_media_id to new asset ID
    try {
      await mediaRepository.updateUserAvatarMediaId(input.userId, newMediaAsset.id);
    } catch (err: any) {
      logger.error('Failed to update user avatar_media_id reference: ' + err.message);
      // Clean up the new media asset since user update failed
      await this.deleteUnreferencedMediaAsset({
        mediaId: newMediaAsset.id,
        requesterUserId: input.userId,
      }).catch(() => {});
      throw err;
    }

    // 4. Clean up previous avatar media asset only AFTER new avatar is attached
    if (previousRecord && previousRecord.id !== newMediaAsset.id) {
      try {
        // Delete DB record first to prevent dangling references
        await mediaRepository.deleteMediaRecord(previousRecord.id);
        // Then delete S3 object
        await mediaStorage.deleteObject(previousRecord.storage_key).catch((s3Err) => {
          logger.error(
            {
              mediaId: previousRecord!.id,
              storageKey: previousRecord!.storage_key,
              operation: 'replaceUserAvatar',
              error: s3Err.message,
            },
            'Failed to cleanup old avatar S3 object during avatar replacement'
          );
        });
      } catch (err: any) {
        logger.error(
          { mediaId: previousRecord.id, operation: 'replaceUserAvatar', error: err.message },
          'Error removing previous avatar media record'
        );
      }
    }

    return newMediaAsset;
  }

  async getMediaObject(id: string): Promise<{ record: MediaAssetRecord; body: Uint8Array }> {
    const record = await mediaRepository.getMediaById(id);
    if (!record) {
      throw new Error('Media asset not found');
    }

    const { body } = await mediaStorage.getObject(record.storage_key);
    return { record, body };
  }

  async deleteUnreferencedMediaAsset(input: { mediaId: string; requesterUserId: string }): Promise<void> {
    const record = await mediaRepository.getMediaById(input.mediaId);
    if (!record) return;

    if (record.owner_user_id !== input.requesterUserId) {
      const err: any = new Error('Forbidden: You do not own this media asset');
      err.code = 'FORBIDDEN';
      throw err;
    }

    const isReferenced = await mediaRepository.isMediaReferenced(input.mediaId);
    if (isReferenced) {
      const err: any = new Error('Conflict: Media asset is currently referenced by a user or question');
      err.code = 'CONFLICT';
      throw err;
    }

    // Order: Delete DB row FIRST to avoid database references to missing objects if DB deletion fails
    await mediaRepository.deleteMediaRecord(input.mediaId);

    // Then delete S3 object
    try {
      await mediaStorage.deleteObject(record.storage_key);
    } catch (err: any) {
      logger.error(
        {
          mediaId: input.mediaId,
          storageKey: record.storage_key,
          operation: 'deleteUnreferencedMediaAsset',
          error: err.message,
        },
        'Failed to delete S3 object during unreferenced media cleanup'
      );
    }
  }
}

export const mediaService = new MediaService();
