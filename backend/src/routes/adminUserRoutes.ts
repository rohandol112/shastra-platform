import { Hono } from 'hono';
import { authenticateJWT, isAdmin } from '../middlewares/authMiddleware';
import * as userController from '../controllers/userController';

export const adminUserRoutes = new Hono();

adminUserRoutes.use('*', authenticateJWT, isAdmin);

adminUserRoutes.get('/', userController.adminList);
adminUserRoutes.get('/:id', userController.adminGet);
adminUserRoutes.put('/:id', userController.adminUpdate);
adminUserRoutes.patch('/:id/role', userController.adminUpdateRole);
adminUserRoutes.patch('/:id/activate', userController.adminActivate);
adminUserRoutes.patch('/:id/deactivate', userController.adminDeactivate);
adminUserRoutes.patch('/:id/password', userController.adminResetPassword);
adminUserRoutes.delete('/:id', userController.adminDelete);
