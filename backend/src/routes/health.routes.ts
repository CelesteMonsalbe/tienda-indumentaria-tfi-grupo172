import { Router } from 'express';
import { healthController } from '../controllers/health.controller';
import type { HealthService } from '../services/health.service';

export function healthRoutes(service: HealthService): Router {
  const router = Router();
  const controller = healthController(service);
  router.get('/health', controller.health);
  router.get('/health/db', controller.database);
  return router;
}
