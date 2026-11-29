import express from 'express';
import type { Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.ts';
import { api } from './routes/api.ts';
import { requestLogger } from './middleware/requestLogger.ts';
import { statsRecorder } from './middleware/statsRecorder.ts';
import { requestTimeout } from './middleware/timeout.ts';
import { hasOwnerKey } from './middleware/auth.ts';
import { authConfig } from './controllers/googleAuthController.ts';
import { storeMiddleware } from './services/store.ts';
import { notFound, errorHandler } from './middleware/errorHandler.ts';

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.trustProxy);
  app.use(helmet());
  app.use(
    cors({
      origin(origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) {
        if (!origin || env.corsOrigins.includes(origin)) return cb(null, true);
        cb(null, false);
      },
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key'],
    }),
  );
  app.use(requestLogger);
  app.use(statsRecorder);
  app.use(requestTimeout(env.requestTimeoutMs));
  // Status login (apakah tombol Google aktif) hanya membaca env; jangan ikut mati bila penyimpanan GitHub bermasalah.
  app.get('/api/auth/config', authConfig);
  // OAuth start hanya membangun URL Google + cookie state; tidak membaca/menulis database.
  // Biarkan redirect Google tetap bekerja meski GitHub DB sedang bermasalah.
  app.use('/api', (req, res, next) => {
    if (req.path === '/auth/google/start') return next();
    return storeMiddleware(req, res, next);
  }); // endpoint lain tetap wajib melewati sinkronisasi database
  app.use(
    '/api',
    rateLimit({
      windowMs: env.rateLimitWindowMs,
      limit: env.rateLimitMax,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      skip: (req) => hasOwnerKey(req), // Owner: tanpa batas permanen, termasuk limit per-IP
      // Di belakang Cloudflare Tunnel, IP klien asli ada di CF-Connecting-IP (origin tidak terbuka langsung).
      keyGenerator: (req) => (env.behindCloudflare && req.get('cf-connecting-ip')) || req.ip || 'unknown',
      handler: (_req, res) =>
        res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Terlalu banyak request. Coba lagi nanti.' } }),
    }),
  );
  app.use(express.json({ limit: '300kb' }));
  app.use('/api', api);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
