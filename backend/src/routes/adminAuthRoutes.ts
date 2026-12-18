import { Hono } from 'hono';
import { authenticateJWT } from '../middlewares/authMiddleware';
import * as authController from '../controllers/authController';

export const adminAuthRoutes = new Hono();

for (const prefix of ['', '/jwt']) {
  adminAuthRoutes.post(`${prefix}/login`, authController.adminLogin);
  adminAuthRoutes.get(`${prefix}/profile`, authenticateJWT, authController.getProfile);
}
