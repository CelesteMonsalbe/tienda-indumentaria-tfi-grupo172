import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { AuthService } from '../services/auth.service';
import { authenticate, csrf } from '../middlewares/auth.middleware';
import { authController } from '../controllers/auth.controller';

export function authRoutes(service: AuthService, origins: string[], production: boolean): Router {
  const router = Router();
  const ctrl = authController(service, production);
  const limit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Demasiados intentos' } });
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.post('/login', csrf(origins), limit, ctrl.login);
  router.post('/logout', csrf(origins), ctrl.logout);
  router.get('/me', authenticate(service), ctrl.me);
  router.patch('/password', csrf(origins), authenticate(service), ctrl.password);
  return router;
}
