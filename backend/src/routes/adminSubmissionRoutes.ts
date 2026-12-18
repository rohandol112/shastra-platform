import { Hono } from 'hono';
import { authenticateJWT, isStaff } from '../middlewares/authMiddleware';
import * as submissionController from '../controllers/submissionController';

export const adminSubmissionRoutes = new Hono();

// College admins and teachers can view/rejudge submissions for their contests.
adminSubmissionRoutes.use('*', authenticateJWT, isStaff);

adminSubmissionRoutes.get('/', submissionController.adminList);
adminSubmissionRoutes.get('/:id', submissionController.adminGet);
adminSubmissionRoutes.delete('/:id', submissionController.adminDelete);
adminSubmissionRoutes.post('/:id/rejudge', submissionController.adminRejudge);
