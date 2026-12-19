import { Router } from 'express';
import type { AuthService } from '../services/auth.service';
import type { UsersService } from '../services/users.service';
import { authenticate, csrf } from '../middlewares/auth.middleware';
import { authorizeRoles } from '../middlewares/authorization.middleware';
import { usersController } from '../controllers/users.controller';

export function usersRoutes(auth: AuthService, service: UsersService, origins: string[]): Router {
  const router = Router();
  const controller = usersController(service);
  router.use(authenticate(auth), authorizeRoles('administrador'));
  router.get('/', controller.list);
  router.get('/:id', controller.get);
  router.post('/', csrf(origins), controller.create);
  router.patch('/:id', csrf(origins), controller.update);
  router.patch('/:id/status', csrf(origins), controller.status);
  router.patch('/:id/password', csrf(origins), controller.password);
  return router;
}
