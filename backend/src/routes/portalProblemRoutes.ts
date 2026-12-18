import { Hono } from 'hono';
import { authenticateJWT, optionalAuth } from '../middlewares/authMiddleware';
import * as problemController from '../controllers/problemController';

export const portalProblemRoutes = new Hono();

// optionalAuth personalizes results (solved flags, draft preview for admins)
portalProblemRoutes.get('/', optionalAuth, problemController.portalList);
portalProblemRoutes.get('/tags', problemController.portalTags);
portalProblemRoutes.get('/solved', authenticateJWT, problemController.portalSolved);
portalProblemRoutes.get('/:slug', optionalAuth, problemController.portalGet);
