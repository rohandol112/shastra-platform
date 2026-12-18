import { Hono } from 'hono';
import { authenticateJWT } from '../middlewares/authMiddleware';
import * as portalAptitudeController from '../controllers/portalAptitudeController';

export const portalAptitudeRoutes = new Hono();

// Public endpoint: Allow unauthenticated visitors to view published tests & details
portalAptitudeRoutes.get('/tests', portalAptitudeController.portalListPublicTests);
portalAptitudeRoutes.get('/tests/:testId', portalAptitudeController.portalGetTest);

// Protected endpoints: Require logged-in candidate authentication
portalAptitudeRoutes.use('*', authenticateJWT);

portalAptitudeRoutes.get('/tests/:testId/analysis', portalAptitudeController.portalGetAnalysis);
portalAptitudeRoutes.post('/tests/:testId/start', portalAptitudeController.portalStartAttempt);
portalAptitudeRoutes.post('/attempts/:attemptId/submit', portalAptitudeController.portalSubmitAnswer);
portalAptitudeRoutes.post('/attempts/:attemptId/finish', portalAptitudeController.portalFinishAttempt);
