import path from 'path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './config/env';
import { globalRateLimiter, sanitizeStringsMiddleware } from './middlewares/security';
import { geoAccessControl } from './middlewares/geoAccess';
import { errorHandler } from './middlewares/errorHandler';

import authRoutes from './modules/auth/auth.routes';
import researchRoutes from './modules/research/research.routes';
import moderationRoutes from './modules/moderation/moderation.routes';
import pollsRoutes from './modules/polls/polls.routes';
import mapRoutes from './modules/map/map.routes';
import wikiRoutes from './modules/wiki/wiki.routes';
import showcaseRoutes from './modules/showcase/showcase.routes';
import adminRoutes from './modules/admin/admin.routes';
import uploadsRoutes from './modules/uploads/uploads.routes';
import homeRoutes from './modules/home/home.routes';
import searchRoutes from './modules/search/search.routes';
import engagementRoutes from './modules/engagement/engagement.routes';
import usersRoutes from './modules/users/users.routes';
import scamReportsRoutes from './modules/scam-reports/scamReports.routes';
import awarenessRoutes from './modules/awareness/awareness.routes';
import devRequestsRoutes from './modules/dev-requests/devRequests.routes';

const app = express();

app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    hsts: {
      maxAge: 31536000,
      includeSubDomains: true,
      preload: true,
    },
  })
);

const allowedOrigins =
  env.NODE_ENV === 'development'
    ? [env.FRONTEND_URL, 'http://localhost:3000', 'http://127.0.0.1:3000']
    : [env.FRONTEND_URL];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('CORS policy blocked this origin'));
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));
app.use(cookieParser());
app.use(sanitizeStringsMiddleware);
app.use('/api', globalRateLimiter);
app.use('/api', geoAccessControl);

app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')));

app.get('/api/v1/health', (_req, res) => {
  res.status(200).json({
    success: true,
    status: 'OK',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/v1/home', homeRoutes);
app.use('/api/v1/search', searchRoutes);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/research', researchRoutes);
app.use('/api/v1/moderation', moderationRoutes);
app.use('/api/v1/polls', pollsRoutes);
app.use('/api/v1/map', mapRoutes);
app.use('/api/v1/wiki', wikiRoutes);
app.use('/api/v1/showcase', showcaseRoutes);
app.use('/api/v1/scam-reports', scamReportsRoutes);
app.use('/api/v1/awareness', awarenessRoutes);
app.use('/api/v1/dev-requests', devRequestsRoutes);
app.use('/api/v1/uploads', uploadsRoutes);
app.use('/api/v1/engagement', engagementRoutes);
app.use('/api/v1/users', usersRoutes);
app.use('/api/v1/admin', adminRoutes);

app.use((_req, res) => {
  res.status(404).json({
    success: false,
    message: 'অনুরোধকৃত API ঠিকানা পাওয়া যায়নি।',
  });
});

app.use(errorHandler);

export default app;