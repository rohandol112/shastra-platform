import { Hono } from 'hono';
import { authenticateJWT } from '../middlewares/authMiddleware';
import * as promptController from '../controllers/promptEvaluationController';

export const portalPromptRoutes = new Hono();

portalPromptRoutes.use('*', authenticateJWT);

portalPromptRoutes.post('/test', promptController.portalTestPrompt);
portalPromptRoutes.post('/submit', promptController.portalSubmitPrompt);
portalPromptRoutes.get('/submissions', promptController.portalListPromptSubmissions);
portalPromptRoutes.get('/jobs/:jobId', promptController.portalGetPromptEvaluation);
