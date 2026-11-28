import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as c from '../controllers/apiController.js';
import * as a from '../controllers/accountController.js';
import * as am from '../controllers/alightMotionController.js';
import * as tt from '../controllers/tiktokController.js';
import * as g from '../controllers/googleAuthController.js';
import * as ce from '../controllers/customEndpointController.js';
import * as pay from '../controllers/paymentController.js';
import { scrapeEndpoints } from '../scrape/endpoints.js';
import { requireAdmin, requireApiKey, requireApiKeyFor, requireSession } from '../middleware/auth.js';

const authLimiter = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Terlalu banyak percobaan. Coba lagi sebentar.' } }),
});

// Express 4 tidak menangkap promise yang ditolak; bungkus handler async.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const api = Router();

// Publik
api.get('/health', c.health);
api.get('/docs', c.getDocs);
api.get('/stats', c.getStats);
api.get('/openapi.json', c.getOpenApi);
api.get('/changelog', c.getChangelog);
api.get('/plans', c.getPlans);
api.get('/leaderboard', a.leaderboard);
api.get('/payments/config', pay.config);
api.post('/payments/webhook', express.urlencoded({ extended: false, limit: '50kb' }), wrap(pay.webhook)); // dipanggil payment gateway

// Akun
api.get('/auth/config', g.authConfig);
api.get('/auth/google/start', authLimiter, g.start);
api.get('/auth/google/callback', authLimiter, wrap(g.callback));
api.post('/auth/register', authLimiter, wrap(a.register));
api.post('/auth/login', authLimiter, wrap(a.login));
api.get('/auth/me', requireSession, a.me);
api.patch('/me', requireSession, a.updateMe);
api.put('/me/avatar', requireSession, a.setAvatar);
api.delete('/me/avatar', requireSession, a.clearAvatar);
api.post('/me/password', authLimiter, requireSession, wrap(a.changePassword));
api.get('/me/dashboard', requireSession, a.dashboard);
api.get('/me/logs', requireSession, a.requestLog);

// API key
api.get('/keys', requireSession, a.keysList);
api.post('/keys', requireSession, a.keysCreate);
api.post('/me/apikey/rotate', requireSession, a.apiKeyRotate);
api.put('/me/apikey/custom', requireSession, requireAdmin, a.apiKeyCustom); // Owner: API key bebas/custom
api.delete('/keys/:id', requireSession, a.keysRevoke);

// Pembelian paket (payment gateway)
api.post('/me/orders', authLimiter, requireSession, wrap(pay.create));
api.get('/me/orders', requireSession, pay.list);
api.get('/me/orders/:id', requireSession, wrap(pay.get));

// Feedback
api.get('/feedback', requireSession, a.feedbackMine);
api.post('/feedback', requireSession, a.feedbackCreate);

// Admin
api.put('/admin/users/plan', requireSession, requireAdmin, a.adminSetPlan);
api.put('/admin/plans/:id/prices', requireSession, requireAdmin, a.adminSetPlanPrices); // Owner: atur harga paket
api.get('/admin/feedback', requireSession, requireAdmin, a.adminFeedback);

// Endpoint kustom (khusus Owner): kategori, path, kode/scrape/respons otomatis dibuat lewat dashboard.
// Mode code: kode JavaScript disimpan sebagai file di scrape/custom/ dan langsung aktif.
api.get('/admin/custom-endpoints', requireSession, requireAdmin, ce.adminList);
api.post('/admin/custom-endpoints', requireSession, requireAdmin, wrap(ce.adminCreate));
api.post('/admin/custom-endpoints/test', requireSession, requireAdmin, wrap(ce.adminTest)); // tes kode sebelum disimpan
api.put('/admin/custom-endpoints/:id', requireSession, requireAdmin, wrap(ce.adminUpdate));
api.delete('/admin/custom-endpoints/:id', requireSession, requireAdmin, wrap(ce.adminDelete));
api.get('/custom-endpoints', ce.publicList); // daftar ringkas publik, untuk dokumentasi

// Dipakai klien dengan API key
api.get('/v1/me', requireApiKey, a.keyInfo); // info kuota untuk key ini (fungsi, bukan endpoint scraper)

// ============================================================
// Endpoint scraper (wajib X-API-Key; kuota sesuai paket, Owner tanpa batas)
// Daftar route ada di scrape/endpoints.js (folder scrape/); hanya route ini yang dihitung sebagai endpoint.
// ============================================================
const scrapeHandlers = { alightSend: am.send, alightVerify: am.verify, tiktok: tt.downloadHandler };
for (const e of scrapeEndpoints) {
  const handler = scrapeHandlers[e.handler];
  if (!handler) throw new Error(`Handler scraper tidak dikenal: ${e.handler}`);
  const guard = e.feature ? requireApiKeyFor(e.feature) : requireApiKey;
  api[e.method.toLowerCase()](e.path, guard, wrap(handler));
}

// Endpoint kustom buatan Owner (disimpan di store, bukan di kode): path selalu diawali /custom/,
// jadi tidak pernah bentrok dengan route di atas. Method dicocokkan di dalam handler.
api.all('/custom/*', requireApiKey, wrap(ce.run));
