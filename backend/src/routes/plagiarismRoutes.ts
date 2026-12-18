import { Hono } from 'hono';
import { authenticateJWT, isContentStaff } from '../middlewares/authMiddleware';
import * as plagiarismController from '../controllers/plagiarismController';

export const plagiarismRoutes = new Hono();

// Super admins, college admins, teachers only.
plagiarismRoutes.use('*', authenticateJWT, isContentStaff);

// Static routes before the parameterized ones.
plagiarismRoutes.post('/scan', plagiarismController.scanContest);
plagiarismRoutes.get('/scan/:jobId', plagiarismController.getScanJob);
plagiarismRoutes.get('/contests', plagiarismController.listContests);
plagiarismRoutes.get('/reports/:id', plagiarismController.getReport);
plagiarismRoutes.patch('/reports/:id', plagiarismController.resolveReport);
plagiarismRoutes.get('/contests/:contestId/reports', plagiarismController.listReports);
