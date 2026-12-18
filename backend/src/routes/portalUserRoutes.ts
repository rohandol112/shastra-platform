import { Hono } from 'hono';
import { authenticateJWT } from '../middlewares/authMiddleware';
import * as userController from '../controllers/userController';

export const portalUserRoutes = new Hono();

portalUserRoutes.get('/leaderboard', userController.portalGetLeaderboard);
portalUserRoutes.get('/me', authenticateJWT, userController.portalGetCurrentUser);
portalUserRoutes.put('/me', authenticateJWT, userController.portalUpdateProfile);
portalUserRoutes.get('/me/activity', authenticateJWT, userController.portalGetActivity);
portalUserRoutes.get('/me/rank', authenticateJWT, userController.portalGetRank);
portalUserRoutes.get('/profile/:username', userController.portalGetProfile);
// Frontend path: GET /portal/users/:username
portalUserRoutes.get('/:username', userController.portalGetProfile);
