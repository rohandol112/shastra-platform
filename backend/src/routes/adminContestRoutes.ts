import { Hono } from 'hono';
import { authenticateJWT, isStaff } from '../middlewares/authMiddleware';
import * as contestController from '../controllers/contestController';
import * as sectionController from '../controllers/contestSectionController';
import * as analyticsController from '../controllers/contestAnalyticsController';

export const adminContestRoutes = new Hono();

// College admins and teachers can run their own contests.
adminContestRoutes.use('*', authenticateJWT, isStaff);

adminContestRoutes.get('/', contestController.adminList);
adminContestRoutes.post('/', contestController.adminCreate);
adminContestRoutes.get('/:id', contestController.adminGet);
adminContestRoutes.put('/:id', contestController.adminUpdate);
adminContestRoutes.delete('/:id', contestController.adminDelete);
adminContestRoutes.patch('/:id/status', contestController.adminUpdateStatus);
adminContestRoutes.post('/:id/problems', contestController.adminAddProblem);
adminContestRoutes.delete('/:id/problems/:problemId', contestController.adminRemoveProblem);
// Multi-section contests (coding / aptitude / technical — each one optional).
// `:kind` is CODING | APTITUDE | TECHNICAL.
adminContestRoutes.get('/:id/sections', sectionController.adminListSections);
adminContestRoutes.put('/:id/sections', sectionController.adminConfigureSections);
adminContestRoutes.put('/:id/sections/:kind/problems', sectionController.adminSetSectionProblems);
adminContestRoutes.put('/:id/sections/:kind/questions', sectionController.adminSetSectionQuestions);
adminContestRoutes.post('/:id/sections/:kind/questions/import', sectionController.adminImportSectionQuestions);
adminContestRoutes.post('/sections/:kind/questions/preview', sectionController.adminPreviewSectionImport);

// Result analysis: section -> topic -> question, and the export built from it.
adminContestRoutes.get('/:id/analysis', analyticsController.adminContestAnalysis);
adminContestRoutes.get('/:id/analysis/students', analyticsController.adminStudentBreakdown);
adminContestRoutes.get('/:id/results.csv', analyticsController.adminExportResults);

adminContestRoutes.get('/:id/participants', contestController.adminGetParticipants);
adminContestRoutes.get('/:id/leaderboard', contestController.adminGetLeaderboard);
adminContestRoutes.get('/:id/export', contestController.adminExportResults);
