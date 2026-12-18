import { Hono } from 'hono';
import { authenticateJWT } from '../middlewares/authMiddleware';
import * as draftController from '../controllers/assessmentDraftController';

export const portalAssessmentRoutes = new Hono();

portalAssessmentRoutes.use('*', authenticateJWT);
portalAssessmentRoutes.get('/drafts', draftController.portalGetDraft);
portalAssessmentRoutes.put('/drafts', draftController.portalSaveDraft);
