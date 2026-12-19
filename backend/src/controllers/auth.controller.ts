import type { CookieOptions, RequestHandler } from 'express';
import type { AuthService } from '../services/auth.service';
import { HttpError } from '../middlewares/error-handler';
import { cookieName } from '../middlewares/auth.middleware';
import { loginSchema, passwordSchema } from '../validations/auth.validation';

export function authController(service: AuthService, production: boolean) {
  const cookie: CookieOptions = { httpOnly: true, secure: production, sameSite: 'lax', path: '/' };
  const login: RequestHandler = async (req, res) => {
    const input = loginSchema.safeParse(req.body);
    if (!input.success) throw new HttpError(400, 'Datos inválidos');
    const result = await service.login(input.data.email, input.data.password);
    res.cookie(cookieName, result.token, { ...cookie, expires: result.expires });
    res.json({ user: result.user });
  };
  const logout: RequestHandler = async (req, res) => {
    await service.logout(typeof req.cookies?.[cookieName] === 'string' ? req.cookies[cookieName] as string : undefined);
    res.clearCookie(cookieName, cookie);
    res.status(204).end();
  };
  const me: RequestHandler = (req, res) => { res.json({ user: req.auth!.user }); };
  const password: RequestHandler = async (req, res) => {
    const input = passwordSchema.safeParse(req.body);
    if (!input.success) throw new HttpError(400, 'Datos inválidos');
    await service.changePassword(req.auth!, input.data.currentPassword, input.data.newPassword);
    res.clearCookie(cookieName, cookie);
    res.status(204).end();
  };
  return { login, logout, me, password };
}
