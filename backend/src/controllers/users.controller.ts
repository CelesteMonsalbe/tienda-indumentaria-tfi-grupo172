import type { RequestHandler } from 'express';
import type { UsersService } from '../services/users.service';
import { HttpError } from '../middlewares/error-handler';
import { createUserSchema, getUserParamsSchema, listUsersQuerySchema, updateUserSchema, updateUserStatusSchema, resetUserPasswordSchema } from '../validations/users.validation';

export function usersController(service: UsersService) {
  const list: RequestHandler = async (req, res) => {
    const parsed = listUsersQuerySchema.safeParse(req.query);
    if (!parsed.success) throw new HttpError(400, 'Datos inválidos');
    res.json(await service.list(parsed.data));
  };
  const get: RequestHandler = async (req, res) => {
    const parsed = getUserParamsSchema.safeParse(req.params);
    if (!parsed.success) throw new HttpError(400, 'Datos inválidos');
    res.json({ user: await service.get(parsed.data.id) });
  };
  const create: RequestHandler = async (req, res) => {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, 'Datos inválidos');
    const user = await service.create(req.auth!, parsed.data);
    res.status(201).json({ user });
  };
  const update: RequestHandler = async (req, res) => {
    const params = getUserParamsSchema.safeParse(req.params);
    const body = updateUserSchema.safeParse(req.body);
    if (!params.success || !body.success) throw new HttpError(400, 'Datos inválidos');
    res.json({ user: await service.update(req.auth!, params.data.id, body.data) });
  };
  const status: RequestHandler = async (req, res) => {
    const params = getUserParamsSchema.safeParse(req.params);
    const body = updateUserStatusSchema.safeParse(req.body);
    if (!params.success || !body.success) throw new HttpError(400, 'Datos inválidos');
    res.json({ user: await service.updateStatus(req.auth!, params.data.id, body.data.activo) });
  };
  const password: RequestHandler = async (req, res) => {
    const params = getUserParamsSchema.safeParse(req.params);
    const body = resetUserPasswordSchema.safeParse(req.body);
    if (!params.success || !body.success) throw new HttpError(400, 'Datos inválidos');
    await service.resetPassword(req.auth!, params.data.id, body.data.newPassword);
    res.status(204).end();
  };
  return { list, get, create, update, status, password };
}
