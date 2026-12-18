import { Hono } from 'hono';
import { authenticateJWT, isStaff } from '../middlewares/authMiddleware';
import * as adminAptitudeController from '../controllers/adminAptitudeController';

export const adminAptitudeRoutes = new Hono();

// Staff, not platform-admin-only: college admins and teachers author the
// aptitude papers their own students sit, and locking this to ADMIN takes that
// away from every college.
//
// Known limitation: aptitude_questions has no college column, so the bank is
// shared platform-wide and any staff member can see every question's answer
// key. Add a collegeId to the aptitude tables to scope this properly.
adminAptitudeRoutes.use('*', authenticateJWT, isStaff);

adminAptitudeRoutes.get('/tests', adminAptitudeController.adminListTests);
adminAptitudeRoutes.post('/tests', adminAptitudeController.adminCreateTest);
adminAptitudeRoutes.put('/tests/:id', adminAptitudeController.adminUpdateTest);
adminAptitudeRoutes.patch('/tests/:id/publish', adminAptitudeController.adminToggleTestPublish);
adminAptitudeRoutes.post('/tests/:id/regrade', adminAptitudeController.adminRegradeTest);
adminAptitudeRoutes.delete('/tests/:id', adminAptitudeController.adminDeleteTest);

adminAptitudeRoutes.get('/questions', adminAptitudeController.adminListQuestions);
adminAptitudeRoutes.post('/questions', adminAptitudeController.adminCreateQuestion);
adminAptitudeRoutes.put('/questions/:id', adminAptitudeController.adminUpdateQuestion);
adminAptitudeRoutes.delete('/questions/:id', adminAptitudeController.adminDeleteQuestion);
