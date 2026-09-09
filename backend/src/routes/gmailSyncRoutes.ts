import { Hono } from 'hono';
import { authenticateJWT, optionalAuth } from '../middlewares/authMiddleware';
import * as gmailSyncController from '../controllers/gmailSyncController';

export const gmailSyncRoutes = new Hono();

// ── Public / Dual-Mode OAuth Routes (No pre-existing Bearer token required) ──
// Unauthenticated users sign up / log in directly via Google and receive a
// Platform JWT. Authenticated users link their existing platform account —
// which is why these use optionalAuth rather than rejecting anonymous callers.
gmailSyncRoutes.get('/auth/url', optionalAuth, gmailSyncController.getAuthUrl);
gmailSyncRoutes.get('/auth/callback', optionalAuth, gmailSyncController.oauthCallback);
gmailSyncRoutes.get('/auth/status', optionalAuth, gmailSyncController.getConnectionStatus);

// ── Protected Routes (Require Bearer JWT) ───────────────────────────
// Attached per route. A blanket `use('*', authenticateJWT)` declared *after*
// the public routes above only failed to run on them by accident (their
// handlers happen to return without calling next()) — one added `await next()`
// upstream would have started 401-ing the entire public OAuth flow.
gmailSyncRoutes.delete('/auth/disconnect', authenticateJWT, gmailSyncController.disconnect);

// ── Sync ────────────────────────────────────────────────────────────
gmailSyncRoutes.post('/sync', authenticateJWT, gmailSyncController.triggerSync);

// ── Data ────────────────────────────────────────────────────────────
gmailSyncRoutes.get('/emails', authenticateJWT, gmailSyncController.listEmails);
gmailSyncRoutes.get('/events', authenticateJWT, gmailSyncController.listEvents);
gmailSyncRoutes.get('/stats', authenticateJWT, gmailSyncController.getSyncStats);
