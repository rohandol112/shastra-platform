import { Hono } from 'hono';
import { authenticateJWT, isStaff, canGenerateTestCases } from '../middlewares/authMiddleware';
import * as problemController from '../controllers/problemController';

export const adminProblemRoutes = new Hono();

// College admins and teachers manage problems too (shared problem pool).
adminProblemRoutes.use('*', authenticateJWT, isStaff);

adminProblemRoutes.get('/', problemController.adminList);
adminProblemRoutes.post('/', problemController.adminCreate);
adminProblemRoutes.post('/bulk-upload', problemController.adminBulkUpload);
adminProblemRoutes.post('/import', problemController.adminImportProblems);
adminProblemRoutes.post('/import/fetch', problemController.adminImportFetch);

// Test-case routes on the static prefix must come before /:id
adminProblemRoutes.put('/testcases/:testCaseId', problemController.adminUpdateTestCase);
adminProblemRoutes.delete('/testcases/:testCaseId', problemController.adminDeleteTestCase);
adminProblemRoutes.get('/testcases/generate/:jobId', problemController.adminGetGenerateJob);
// Preview one sample input from a spec (no problem/judge needed).
adminProblemRoutes.post('/testcases/spec-preview', canGenerateTestCases, problemController.adminPreviewInputSpec);

adminProblemRoutes.get('/:id', problemController.adminGet);
adminProblemRoutes.put('/:id', problemController.adminUpdate);
adminProblemRoutes.delete('/:id', problemController.adminDelete);
adminProblemRoutes.post('/:id/testcases', problemController.adminAddTestCase);
adminProblemRoutes.post('/:id/testcases/bulk', problemController.adminAddTestCasesBulk);
adminProblemRoutes.get('/:id/testcases', problemController.adminGetTestCases);
adminProblemRoutes.get('/:id/testcases/export', problemController.adminExportTestCasesZip);
// Runs untrusted code repeatedly via Judge0 — scoped to ADMIN/COLLEGE_ADMIN/TEACHER only.
adminProblemRoutes.post('/:id/testcases/generate', canGenerateTestCases, problemController.adminGenerateTestCases);
// Solution-only: describe input shape via a spec, we generate inputs + run the solution.
adminProblemRoutes.post('/:id/testcases/generate-from-solution', canGenerateTestCases, problemController.adminGenerateFromSolution);
