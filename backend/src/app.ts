import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { healthRoutes } from './routes/health.routes';
import { errorHandler, notFound } from './middlewares/error-handler';
import type { HealthService } from './services/health.service';

export function createApp(service: HealthService, corsOrigins: string[]) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: corsOrigins }));
  app.use(express.json());
  app.use('/api', healthRoutes(service));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
