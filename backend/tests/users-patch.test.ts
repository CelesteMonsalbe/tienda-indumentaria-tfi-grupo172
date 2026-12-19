import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';
import { createApp } from '../src/app';
import { HealthService } from '../src/services/health.service';
import { UsersService } from '../src/services/users.service';
import { UsersRepository } from '../src/repositories/users.repository';
import { AdminTransactionRepository } from '../src/repositories/admin-transaction.repository';
import type { AuthService } from '../src/services/auth.service';
import { verifyPassword } from '../src/utils/password';

const origin = 'http://localhost:5173';
const actor = { user: { id: 1, nombre: 'Admin', email: 'admin@example.com', rol: 'administrador' as const }, sessionId: 'sesion' };
const base = { id: 2, nombre: 'Nombre', email: 'a@example.com', rol: 'administrador' as const, activo: true, creado_en: '2026-12-08T10:00:00.000000' };
function setup(role: 'administrador' | 'operativo' | 'ausente' = 'administrador') {
  const auth = { authenticate: vi.fn(async (token?: string) => token && role !== 'ausente' ? { ...actor, user: { ...actor.user, rol: role } } : null) } as unknown as AuthService;
  const current = { ...base };
  const findLocked = vi.fn().mockImplementation(async (_client, id) => id === 1 ? { ...current, id: 1 } : current);
  const update = vi.fn().mockImplementation(async (_client, _id, changes) => ({ ...current, ...changes }));
  const updateStatus = vi.fn().mockImplementation(async (_client, _id, active) => ({ ...current, activo: active }));
  const updatePassword = vi.fn().mockResolvedValue(undefined);
  const revokeSessions = vi.fn().mockResolvedValue(undefined);
  const repo = { findLocked, update, updateStatus, updatePassword, revokeSessions } as unknown as UsersRepository;
  const write = vi.fn(async (_actor, id, action) => action({}, new Map([[id, { id, rol: current.rol, activo: current.activo }]])));
  const countActiveAdministrators = vi.fn().mockResolvedValue(2);
  const service = new UsersService(repo, { write, countActiveAdministrators } as unknown as AdminTransactionRepository);
  const app = createApp(new HealthService({ check: vi.fn() }), [origin], auth, false, service);
  const patch = (path: string) => request(app).patch(path).set('Cookie', 'tienda_session=ficticia').set('Origin', origin);
  return { app, patch, current, findLocked, update, updateStatus, updatePassword, revokeSessions, write, countActiveAdministrators };
}

describe('PATCH administrativos', () => {
  it.each(['/api/users/2', '/api/users/2/status', '/api/users/2/password'])('exige sesión, administrador y Origin: %s', async (path) => {
    const t = setup();
    const noAuth = await request(t.app).patch(path).set('Origin', origin).send({});
    expect(noAuth.status).toBe(401); expect(noAuth.headers['cache-control']).toBe('no-store');
    expect((await setup('operativo').patch(path).send({})).status).toBe(403);
    expect((await request(t.app).patch(path).set('Cookie', 'tienda_session=ficticia').send({})).status).toBe(403);
  });
  it('rechaza entradas inválidas y campos adicionales', async () => {
    const t = setup();
    for (const [path, body] of [['/api/users/2', {}], ['/api/users/2', { activo: false }], ['/api/users/2/status', { activo: 'false' }], ['/api/users/2/password', { newPassword: 'corta' }], ['/api/users/0', { nombre: 'X' }]] as const) {
      expect((await t.patch(path).send(body)).status).toBe(400);
    }
    expect(t.write).not.toHaveBeenCalled();
  });
  it('modifica nombre y correo sin revocar, normaliza y no expone datos sensibles', async () => {
    const t = setup(); const response = await t.patch('/api/users/2').send({ nombre: ' Nuevo ', email: ' NUEVO@EXAMPLE.COM ' });
    expect(response.status).toBe(200); expect(response.headers['cache-control']).toBe('no-store');
    expect(t.update.mock.calls[0][2]).toEqual({ nombre: 'Nuevo', email: 'nuevo@example.com' });
    expect(t.revokeSessions).not.toHaveBeenCalled(); expect(response.text).not.toContain('password');
  });
  it('revoca por cambio efectivo de rol, pero no por operaciones sin cambios', async () => {
    const t = setup();
    expect((await t.patch('/api/users/2').send({ rol: 'administrador', nombre: 'Nombre' })).status).toBe(200);
    expect(t.update).not.toHaveBeenCalled(); expect(t.revokeSessions).not.toHaveBeenCalled();
    expect((await t.patch('/api/users/2').send({ rol: 'operativo' })).status).toBe(200);
    expect(t.countActiveAdministrators).toHaveBeenCalledOnce(); expect(t.revokeSessions).toHaveBeenCalledOnce();
  });
  it('protege al último administrador incluso en cambios propios', async () => {
    const t = setup(); t.countActiveAdministrators.mockResolvedValue(1);
    expect((await t.patch('/api/users/1').send({ rol: 'operativo' })).status).toBe(409);
    expect((await t.patch('/api/users/1/status').send({ activo: false })).status).toBe(409);
    expect(t.update).not.toHaveBeenCalled(); expect(t.updateStatus).not.toHaveBeenCalled(); expect(t.revokeSessions).not.toHaveBeenCalled();
    t.countActiveAdministrators.mockResolvedValue(2);
    expect((await t.patch('/api/users/1').send({ rol: 'operativo' })).status).toBe(200);
    expect((await t.patch('/api/users/1/status').send({ activo: false })).status).toBe(200);
  });
  it('desactiva y revoca; repetición y reactivación no revocan', async () => {
    const t = setup(); expect((await t.patch('/api/users/2/status').send({ activo: false })).status).toBe(200);
    expect(t.revokeSessions).toHaveBeenCalledOnce();
    t.current.activo = false; t.revokeSessions.mockClear(); t.updateStatus.mockClear();
    expect((await t.patch('/api/users/2/status').send({ activo: false })).status).toBe(200);
    expect(t.updateStatus).not.toHaveBeenCalled();
    expect((await t.patch('/api/users/2/status').send({ activo: true })).status).toBe(200);
    expect(t.revokeSessions).not.toHaveBeenCalled();
  });
  it('restablece contraseña para cuentas inactivas y prohíbe la propia', async () => {
    const t = setup(); t.current.activo = false; const password = 'contraseña ficticia segura';
    expect((await t.patch('/api/users/1/password').send({ newPassword: password })).status).toBe(403);
    expect(t.write).not.toHaveBeenCalled();
    const response = await t.patch('/api/users/2/password').send({ newPassword: password });
    expect(response.status).toBe(204); expect(await verifyPassword(t.updatePassword.mock.calls[0][2], password)).toBe(true);
    expect(t.revokeSessions).toHaveBeenCalledOnce(); expect(response.text).toBe('');
  });
  it('maneja ausentes, conflicto de correo y errores internos sin detalles', async () => {
    const t = setup(); t.findLocked.mockResolvedValueOnce(null);
    expect((await t.patch('/api/users/2').send({ nombre: 'X' })).status).toBe(404);
    t.update.mockRejectedValueOnce({ code: '23505', constraint: 'usuario_email_lower_uidx' });
    expect((await t.patch('/api/users/2').send({ email: 'new@example.com' })).status).toBe(409);
    t.updateStatus.mockRejectedValueOnce(new Error('dato sensible'));
    const response = await t.patch('/api/users/2/status').send({ activo: false });
    expect(response.status).toBe(500); expect(response.text).not.toContain('dato sensible'); expect(response.headers['cache-control']).toBe('no-store');
  });
  it('devuelve 404 en los tres endpoints si el objetivo no existe', async () => {
    const t = setup(); t.write.mockImplementation(async (_actor, _id, action) => action({}, new Map()));
    expect((await t.patch('/api/users/99').send({ nombre: 'X' })).status).toBe(404);
    expect((await t.patch('/api/users/99/status').send({ activo: false })).status).toBe(404);
    expect((await t.patch('/api/users/99/password').send({ newPassword: 'contraseña ficticia segura' })).status).toBe(404);
    expect(t.updatePassword).not.toHaveBeenCalled();
  });
  it('detiene modificaciones si falla la revalidación transaccional', async () => {
    const t = setup(); const { HttpError } = await import('../src/middlewares/error-handler');
    t.write.mockRejectedValueOnce(new HttpError(401, 'Credenciales o sesión inválidas'));
    expect((await t.patch('/api/users/2/status').send({ activo: false })).status).toBe(401);
    expect(t.updateStatus).not.toHaveBeenCalled(); expect(t.revokeSessions).not.toHaveBeenCalled();
  });
});

describe('rollback simulado', () => {
  it('revierte y libera si falla la revocación tras actualizar', async () => {
    const query = vi.fn(async (sql: string, params?: unknown[]) => {
      if (sql.includes('FROM usuario WHERE id') && sql.includes('FOR UPDATE')) return { rows: [{ id: params![0], rol: 'administrador', activo: true }], rowCount: 1 };
      if (sql.includes('FROM sesion')) return { rows: [{ id: 'sesion' }], rowCount: 1 };
      if (sql.includes('SELECT u.id')) return { rows: [base], rowCount: 1 };
      if (sql.includes('count(*)')) return { rows: [{ total: '2' }], rowCount: 1 };
      if (sql.includes('UPDATE usuario')) return { rows: [{ ...base, rol: 'operativo' }], rowCount: 1 };
      if (sql.includes('UPDATE sesion')) throw new Error('fallo simulado');
      return { rows: [], rowCount: 0 };
    });
    const release = vi.fn(); const pool = { connect: vi.fn().mockResolvedValue({ query, release }) } as unknown as Pool;
    const service = new UsersService(new UsersRepository(pool), new AdminTransactionRepository(pool));
    await expect(service.update(actor, 2, { rol: 'operativo' })).rejects.toThrow('fallo simulado');
    expect(query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK'); expect(release).toHaveBeenCalledOnce();
  });
});
