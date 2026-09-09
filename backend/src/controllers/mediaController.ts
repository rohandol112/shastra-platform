import type { Context } from 'hono';
import { mediaService } from '../services/mediaService';
import { mediaRepository } from '../repositories/mediaRepository';
import { ImageValidationError } from '../services/imageValidation';
import { logger } from '../utils/logger';
import { canManageOwnedResource } from '../utils/authorization';

const STAFF_ROLES = new Set(['ADMIN', 'MODERATOR', 'COLLEGE_ADMIN', 'TEACHER', 'PROBLEM_SETTER']);

export async function uploadAvatarController(c: Context) {
  try {
    const user = c.get('user');
    if (!user) {
      return c.json({ success: false, error: 'Unauthorized: Authentication required', code: 'UNAUTHENTICATED' }, 401);
    }

    const body = await c.req.parseBody();
    const file = body['file'];

    if (!file || !(file instanceof File)) {
      return c.json({ success: false, error: 'File is required in "file" field', code: 'INVALID_IMAGE' }, 400);
    }

    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);

    // Replaces avatar, updates users.avatar_media_id, and cleans up previous avatar safely
    const record = await mediaService.replaceUserAvatar({
      userId: user.id,
      bytes,
    });

    return c.json(
      {
        success: true,
        data: {
          mediaId: record.id,
          mimeType: record.mime_type,
          size: record.size,
        },
      },
      201
    );
  } catch (err: any) {
    if (err instanceof ImageValidationError) {
      return c.json({ success: false, error: err.message, code: err.code }, 400);
    }
    logger.error({ err }, 'Failed to upload avatar');
    return c.json({ success: false, error: err.message || 'Failed to upload avatar', code: 'SERVER_ERROR' }, 500);
  }
}

export async function uploadProblemImageController(c: Context) {
  try {
    const user = c.get('user');
    if (!user) {
      return c.json({ success: false, error: 'Unauthorized: Authentication required', code: 'UNAUTHENTICATED' }, 401);
    }

    const role = user.role?.toUpperCase() || '';
    if (!STAFF_ROLES.has(role)) {
      return c.json({ success: false, error: 'Forbidden: Staff or Problem Setter role required', code: 'FORBIDDEN' }, 403);
    }

    const body = await c.req.parseBody();
    const file = body['file'];

    if (!file || !(file instanceof File)) {
      return c.json({ success: false, error: 'File is required in "file" field', code: 'INVALID_IMAGE' }, 400);
    }

    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);

    const record = await mediaService.createMediaAsset({
      bytes,
      purpose: 'problem_image',
      ownerUserId: user.id,
    });

    return c.json(
      {
        success: true,
        data: {
          mediaId: record.id,
          mimeType: record.mime_type,
          size: record.size,
        },
      },
      201
    );
  } catch (err: any) {
    if (err instanceof ImageValidationError) {
      return c.json({ success: false, error: err.message, code: err.code }, 400);
    }
    logger.error({ err }, 'Failed to upload problem image');
    return c.json({ success: false, error: err.message || 'Failed to upload problem image', code: 'SERVER_ERROR' }, 500);
  }
}

export async function serveMediaController(c: Context) {
  try {
    const id = c.req.param('id') || '';
    const record = await mediaRepository.getMediaById(id);

    if (!record) {
      return c.json({ success: false, error: 'Media asset not found', code: 'NOT_FOUND' }, 404);
    }

    const user = c.get('user');

    // 1. Purpose-aware access control
    if (record.purpose === 'avatar') {
      // Avatars are public
      const { body } = await mediaService.getMediaObject(id);
      return c.body(body as any, 200, {
        'Content-Type': record.mime_type,
        'Content-Length': record.size.toString(),
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
    }

    // 2. Purpose is 'problem_image' — Requires Authentication!
    if (!user) {
      return c.json({ success: false, error: 'Unauthorized: Authentication required to access problem diagram', code: 'UNAUTHENTICATED' }, 401);
    }

    const userRole = user.role?.toUpperCase() || '';
    const isStaffUser = STAFF_ROLES.has(userRole);
    const isOwner = record.owner_user_id === user.id;

    if (isStaffUser && !isOwner) {
      const ownerCollegeId = await mediaRepository.getOwnerCollegeId(id);
      if (!canManageOwnedResource(user, ownerCollegeId)) {
        return c.json(
          { success: false, error: 'Forbidden: You do not have permission to view this problem diagram', code: 'FORBIDDEN' },
          403
        );
      }
    } else if (!isStaffUser && !isOwner) {
      // Check if student is authorized for the test/question referencing this media
      const isAuthorizedStudent = await mediaRepository.isStudentAuthorizedForQuestionMedia(user.id, id);
      if (!isAuthorizedStudent) {
        return c.json({ success: false, error: 'Forbidden: You do not have permission to view this problem diagram', code: 'FORBIDDEN' }, 403);
      }
    }

    const { body } = await mediaService.getMediaObject(id);
    return c.body(body as any, 200, {
      'Content-Type': record.mime_type,
      'Content-Length': record.size.toString(),
      'Cache-Control': 'private, max-age=3600',
    });
  } catch (err: any) {
    logger.error({ err }, 'Failed to serve media');
    return c.json({ success: false, error: 'Media not found or error loading object', code: 'NOT_FOUND' }, 404);
  }
}

export async function deleteMediaController(c: Context) {
  try {
    const user = c.get('user');
    if (!user) {
      return c.json({ success: false, error: 'Unauthorized: Authentication required', code: 'UNAUTHENTICATED' }, 401);
    }

    const id = c.req.param('id') || '';

    await mediaService.deleteUnreferencedMediaAsset({
      mediaId: id,
      requesterUserId: user.id,
    });

    return c.body(null, 204);
  } catch (err: any) {
    if (err.code === 'FORBIDDEN') {
      return c.json({ success: false, error: err.message, code: 'FORBIDDEN' }, 403);
    }
    if (err.code === 'CONFLICT') {
      return c.json({ success: false, error: err.message, code: 'CONFLICT' }, 409);
    }
    logger.error({ err }, 'Failed to delete media asset');
    return c.json({ success: false, error: err.message || 'Failed to delete media', code: 'SERVER_ERROR' }, 500);
  }
}
