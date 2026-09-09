import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { authenticateJWT, optionalAuth, isStaff } from '../middlewares/authMiddleware';
import * as mediaController from '../controllers/mediaController';

export const mediaRoutes = new Hono();

// GET /api/media/:id -> Uses optionalAuth so user payload is present if token is sent (via Bearer header or ?token= query param)
mediaRoutes.get('/:id', optionalAuth, mediaController.serveMediaController);

// Shared here so every media-upload route gets the same transport cap;
// purpose-specific authorization and behavior stay in their own endpoints.
// The validator still enforces the actual 200 KB image limit.
const mediaUploadBodyLimit = bodyLimit({ maxSize: 512 * 1024 });
mediaRoutes.post('/avatar', authenticateJWT, mediaUploadBodyLimit, mediaController.uploadAvatarController);
mediaRoutes.post('/problem-image', authenticateJWT, isStaff, mediaUploadBodyLimit, mediaController.uploadProblemImageController);
mediaRoutes.delete('/:id', authenticateJWT, mediaController.deleteMediaController);
