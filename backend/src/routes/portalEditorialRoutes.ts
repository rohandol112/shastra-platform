import { Hono } from 'hono';
import { optionalAuth } from '../middlewares/authMiddleware';
import * as editorialController from '../controllers/editorialController';

export const portalEditorialRoutes = new Hono();

portalEditorialRoutes.get('/problem/:problemId', optionalAuth, editorialController.portalGet);
