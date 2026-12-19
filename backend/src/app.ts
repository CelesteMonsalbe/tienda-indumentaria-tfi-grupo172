import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { healthRoutes } from './routes/health.routes';
import { errorHandler, notFound } from './middlewares/error-handler';
import type { HealthService } from './services/health.service';
import type { AuthService } from './services/auth.service';
import { authRoutes } from './routes/auth.routes';
import { usersRoutes } from './routes/users.routes';
import type { UsersService } from './services/users.service';
import { docsRoutes } from './routes/docs.routes';

export function createApp(service: HealthService, corsOrigins: string[], auth?: AuthService, production = false, users?: UsersService, docsEnabled = false) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: corsOrigins, credentials: true }));
  app.use('/api/auth', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use('/api/users', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  if (docsEnabled && !production) app.use('/api/docs', docsRoutes());
  if (auth) app.use('/api/auth', authRoutes(auth, corsOrigins, production));
  if (auth && users) app.use('/api/users', usersRoutes(auth, users, corsOrigins));
  app.use('/api', healthRoutes(service));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
