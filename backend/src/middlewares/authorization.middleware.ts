import type { RequestHandler } from 'express';
import type { Role } from '../types/auth';
import { HttpError } from './error-handler';

const knownRoles: ReadonlySet<string> = new Set(['administrador', 'operativo']);

// Debe utilizarse después de authenticate; una lista inválida nunca concede acceso.
export function authorizeRoles(...roles: Role[]): RequestHandler {
  const allowed = new Set(roles);
  const validPolicy = roles.length > 0 && roles.every((role) => knownRoles.has(role));
  return (req, _res, next) => {
    if (!req.auth) return next(new HttpError(401, 'Credenciales o sesión inválidas'));
    const role = req.auth.user?.rol;
    if (!validPolicy || typeof role !== 'string' || !knownRoles.has(role) || !allowed.has(role)) {
      return next(new HttpError(403, 'Acceso denegado'));
    }
    next();
  };
}
