import { Hono } from 'hono';
import * as userController from '../controllers/userController';

// Frontend path: GET /api/portal/leaderboard
export const portalLeaderboardRoutes = new Hono();

portalLeaderboardRoutes.get('/', userController.portalGetLeaderboard);
