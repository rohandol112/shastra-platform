import { Hono } from 'hono';
import { authenticateJWT } from '../middlewares/authMiddleware';
import * as authController from '../controllers/authController';

export const portalAuthRoutes = new Hono();

// The frontend calls /portal/auth/jwt/* (legacy path from the Express
// backend); the bare paths are kept as aliases.
for (const prefix of ['', '/jwt']) {
  portalAuthRoutes.post(`${prefix}/login`, authController.portalLogin);
  portalAuthRoutes.post(`${prefix}/register`, authController.portalRegister);
  portalAuthRoutes.get(`${prefix}/profile`, authenticateJWT, authController.getProfile);
  portalAuthRoutes.put(`${prefix}/change-password`, authenticateJWT, authController.changePassword);
}
