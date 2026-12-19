import type { RequestHandler } from 'express';
import { HttpError } from './error-handler';
import type { AuthService } from '../services/auth.service';

export const cookieName = 'tienda_session';
export function authenticate(service: AuthService): RequestHandler {
  return async (req, _res, next) => {
    const token = typeof req.cookies?.[cookieName] === 'string' ? req.cookies[cookieName] as string : undefined;
    const identity = await service.authenticate(token);
    if (!identity) throw new HttpError(401, 'Credenciales o sesión inválidas');
    req.auth = identity;
    next();
  };
}
export function csrf(origins: string[]): RequestHandler {
  return (req, _res, next) => {
    const origin = req.get('Origin');
    if (!origin || !origins.includes(origin)) return next(new HttpError(403, 'Origen no autorizado'));
    next();
  };
}
