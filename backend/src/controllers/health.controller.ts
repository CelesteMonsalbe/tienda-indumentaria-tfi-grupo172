import type { RequestHandler } from 'express';
import type { HealthService } from '../services/health.service';
import { HttpError } from '../middlewares/error-handler';

export function healthController(service: HealthService) {
  const health: RequestHandler = (_req, res) => { res.json({ status: 'ok' }); };
  const database: RequestHandler = async (_req, res) => {
    try {
      await service.checkDatabase();
      res.json({ status: 'ok' });
    } catch {
      throw new HttpError(503, 'Base de datos no disponible');
    }
  };
  return { health, database };
}
