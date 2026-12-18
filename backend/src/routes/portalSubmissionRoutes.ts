import { Hono } from 'hono';
import { authenticateJWT } from '../middlewares/authMiddleware';
import * as submissionController from '../controllers/submissionController';

export const portalSubmissionRoutes = new Hono();

portalSubmissionRoutes.use('*', authenticateJWT);

portalSubmissionRoutes.get('/', submissionController.portalList);
portalSubmissionRoutes.post('/', submissionController.portalCreate);
portalSubmissionRoutes.post('/run', submissionController.portalRun);
portalSubmissionRoutes.post('/run-samples', submissionController.portalRunSamples);
portalSubmissionRoutes.get('/run/:runId', submissionController.portalGetRun);
// Frontend alias: GET /portal/submissions/my
portalSubmissionRoutes.get('/my', submissionController.portalList);
portalSubmissionRoutes.get('/:id', submissionController.portalGet);
