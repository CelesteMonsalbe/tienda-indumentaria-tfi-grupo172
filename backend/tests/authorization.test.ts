import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { authenticate } from '../src/middlewares/auth.middleware';
import { authorizeRoles } from '../src/middlewares/authorization.middleware';
import { errorHandler } from '../src/middlewares/error-handler';
import type { AuthService } from '../src/services/auth.service';
import type { Role } from '../src/types/auth';

function setup(role: unknown) {
  const identity = { user: { id: 1, nombre: 'Prueba', email: 'test@example.com', rol: role }, sessionId: 'sesion-ficticia' };
  const service = { authenticate: vi.fn(async (token?: string) => token === 'sesion-ficticia' ? identity : null) } as unknown as AuthService;
  const app = express();
  app.use(cookieParser());
  app.get('/admin', authenticate(service), authorizeRoles('administrador'), (_req, res) => res.sendStatus(204));
  app.get('/ambos', authenticate(service), authorizeRoles('administrador', 'operativo'), (_req, res) => res.sendStatus(204));
  app.get('/sin-roles', authenticate(service), authorizeRoles(), (_req, res) => res.sendStatus(204));
  app.get('/configuracion-invalida', authenticate(service), authorizeRoles('administrador', 'desconocido' as Role), (_req, res) => res.sendStatus(204));
  app.get('/sin-autenticar', authorizeRoles('administrador'), (_req, res) => res.sendStatus(204));
  app.use(errorHandler);
  const get = (path: string) => request(app).get(path).set('Cookie', 'tienda_session=sesion-ficticia');
  return { app, get, identity, service };
}

describe('autorización por roles', () => {
  it('permite al administrador en una ruta exclusiva', async () => {
    expect((await setup('administrador').get('/admin')).status).toBe(204);
  });
  it('deniega al operativo en una ruta exclusiva', async () => {
    const response = await setup('operativo').get('/admin');
    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'Acceso denegado' });
  });
  it.each(['administrador', 'operativo'])('permite al rol %s si está autorizado', async (role) => {
    expect((await setup(role).get('/ambos')).status).toBe(204);
  });
  it('rechaza sin autenticación válida, incluso si falta el middleware de autenticación', async () => {
    const { app, get } = setup('administrador');
    expect((await request(app).get('/admin')).status).toBe(401);
    expect((await request(app).get('/admin').set('Cookie', 'tienda_session=token-invalido')).status).toBe(401);
    expect((await get('/sin-autenticar')).status).toBe(401);
  });
  it.each(['desconocido', '', null, undefined, 5])('deniega un rol desconocido o inválido', async (role) => {
    expect((await setup(role).get('/ambos')).status).toBe(403);
  });
  it('deniega si no se definieron roles o la política contiene un rol desconocido', async () => {
    const { get } = setup('administrador');
    expect((await get('/sin-roles')).status).toBe(403);
    expect((await get('/configuracion-invalida')).status).toBe(403);
  });
  it('usa la identidad actual proporcionada por el servicio de autenticación', async () => {
    const t = setup('administrador');
    expect((await t.get('/admin')).status).toBe(204);
    t.identity.user.rol = 'operativo';
    expect((await t.get('/admin')).status).toBe(403);
    expect(t.service.authenticate).toHaveBeenCalledWith('sesion-ficticia');
  });
});
