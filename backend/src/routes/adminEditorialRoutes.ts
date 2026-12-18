import { Hono } from 'hono';
import { authenticateJWT, isStaff } from '../middlewares/authMiddleware';
import * as editorialController from '../controllers/editorialController';

export const adminEditorialRoutes = new Hono();

// College admins and teachers can write editorials/solutions for their problems.
adminEditorialRoutes.use('*', authenticateJWT, isStaff);

adminEditorialRoutes.get('/', editorialController.adminList);
adminEditorialRoutes.post('/', editorialController.adminCreate);
adminEditorialRoutes.get('/:id', editorialController.adminGet);
