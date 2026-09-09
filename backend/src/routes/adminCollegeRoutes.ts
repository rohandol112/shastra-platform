import { Hono } from 'hono';
import { authenticateJWT, isAdmin, isStaff } from '../middlewares/authMiddleware';
import * as collegeController from '../controllers/collegeController';

export const adminCollegeRoutes = new Hono();

adminCollegeRoutes.use('*', authenticateJWT);

// Colleges themselves: super admin only
adminCollegeRoutes.post('/', isAdmin, collegeController.createCollege);
adminCollegeRoutes.get('/', isAdmin, collegeController.listColleges);
adminCollegeRoutes.post('/:id/staff', isAdmin, collegeController.createStaff);

// Student management: teachers and college admins too (scoped to their college)
adminCollegeRoutes.post('/students/bulk', isStaff, collegeController.bulkCreateStudents);
adminCollegeRoutes.get('/students', isStaff, collegeController.listStudents);
