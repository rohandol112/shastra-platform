import { Hono } from 'hono';
import { authenticateJWT, isAdmin } from '../middlewares/authMiddleware';
import * as analyticsController from '../controllers/analyticsController';

export const adminAnalyticsRoutes = new Hono();

adminAnalyticsRoutes.use('*', authenticateJWT, isAdmin);

adminAnalyticsRoutes.get('/dashboard', analyticsController.adminDashboardStats);
adminAnalyticsRoutes.get('/submissions', analyticsController.adminSubmissionStats);
adminAnalyticsRoutes.get('/problems', analyticsController.adminProblemStats);
