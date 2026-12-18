import { Hono } from 'hono';
import { authenticateJWT, optionalAuth } from '../middlewares/authMiddleware';
import * as contestController from '../controllers/contestController';
import * as examController from '../controllers/contestExamController';

export const portalContestRoutes = new Hono();

portalContestRoutes.get('/', optionalAuth, contestController.portalList);
portalContestRoutes.get('/upcoming', optionalAuth, contestController.portalUpcoming);
portalContestRoutes.get('/running', optionalAuth, contestController.portalRunning);
portalContestRoutes.get('/my', authenticateJWT, contestController.portalMyContests);
// Sitting a multi-section contest. Registered before '/:slug' so the literal
// 'attempts' prefix is never swallowed by the slug route.
portalContestRoutes.get('/:id/sections', authenticateJWT, examController.portalGetPaper);
portalContestRoutes.post('/:id/sections/:kind/start', authenticateJWT, examController.portalOpenSection);
portalContestRoutes.post('/attempts/:attemptId/questions/:itemType/:itemId/start', authenticateJWT, examController.portalStartQuestion);
portalContestRoutes.post('/attempts/:attemptId/answer', authenticateJWT, examController.portalAnswer);
portalContestRoutes.post('/attempts/:attemptId/finish', authenticateJWT, examController.portalFinishSection);

portalContestRoutes.get('/:slug', optionalAuth, contestController.portalGet);
portalContestRoutes.post('/:id/register', authenticateJWT, contestController.portalRegister);
portalContestRoutes.delete('/:id/register', authenticateJWT, contestController.portalUnregister);
portalContestRoutes.post('/:id/finish', authenticateJWT, contestController.portalFinish);
portalContestRoutes.get('/:id/leaderboard', optionalAuth, contestController.portalLeaderboard);
