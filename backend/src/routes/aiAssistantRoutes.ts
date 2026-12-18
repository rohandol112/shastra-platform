import { Hono } from 'hono';
import { authenticateJWT } from '../middlewares/authMiddleware';
import * as aiController from '../controllers/aiAssistantController';

export const portalAiRoutes = new Hono();

portalAiRoutes.use('*', authenticateJWT);

portalAiRoutes.post('/chat', aiController.portalAiChat);
portalAiRoutes.get('/session', aiController.portalGetAiSession);
portalAiRoutes.delete('/session', aiController.portalClearAiSession);
