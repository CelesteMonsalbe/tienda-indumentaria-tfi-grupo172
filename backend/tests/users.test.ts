import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Pool, PoolClient } from 'pg';
import { createApp } from '../src/app';
import { HealthService } from '../src/services/health.service';
import { UsersService } from '../src/services/users.service';
import { UsersRepository } from '../src/repositories/users.repository';
import { AdminTransactionRepository } from '../src/repositories/admin-transaction.repository';
import { HttpError } from '../src/middlewares/error-handler';
import type { AuthService } from '../src/services/auth.service';
import { verifyPassword } from '../src/utils/password';

const origin = 'http://localhost:5173';
const user = { id: 2, nombre: 'Ejemplo', email: 'a@example.com', rol: 'operativo' as const, activo: true, creado_en: '2026-12-08T12:34:56.000000' };
const actor = { user: { id: 1, nombre: 'Admin', email: 'admin@example.com', rol: 'administrador' as const }, sessionId: 'sesion' };
const input = { nombre: ' Ejemplo ', email: ' A@EXAMPLE.COM ', rol: 'operativo', password: 'contraseña ficticia segura' };

function setup(role: 'administrador' | 'operativo' | 'ausente' = 'administrador') {
  const auth = { authenticate: vi.fn(async (token?: string) => token && role !== 'ausente' ? { ...actor, user: { ...actor.user, rol: role } } : null) } as unknown as AuthService;
  const list = vi.fn().mockResolvedValue({ data: [user], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } });
  const findById = vi.fn().mockResolvedValue(user);
  const insert = vi.fn().mockResolvedValue(user);
  const users = { list, findById, insert } as unknown as UsersRepository;
  const write = vi.fn(async (_actor, _target, callback) => callback({}));
  const service = new UsersService(users, { write } as unknown as AdminTransactionRepository);
  const app = createApp(new HealthService({ check: vi.fn() }), [origin], auth, false, service);
  const get = (path: string) => request(app).get(path).set('Cookie', 'tienda_session=ficticia');
  const post = () => request(app).post('/api/users').set('Cookie', 'tienda_session=ficticia').set('Origin', origin);
  return { app, get, post, list, findById, insert, write };
}

describe('API de usuarios', () => {
  it('autoriza únicamente administrador y aplica no-store también a errores', async () => {
    const admin = setup(); expect((await admin.get('/api/users')).status).toBe(200);
    const denied = await setup('operativo').get('/api/users'); expect(denied.status).toBe(403); expect(denied.headers['cache-control']).toBe('no-store');
    expect((await request(admin.app).get('/api/users')).status).toBe(401);
    expect((await setup('operativo').post().send(input)).status).toBe(403);
    const invalidJson = await request(admin.app).post('/api/users').set('Content-Type', 'application/json').send('{');
    expect(invalidJson.status).toBe(400); expect(invalidJson.headers['cache-control']).toBe('no-store');
  });
  it('valida filtros y paginación, y transmite valores normalizados', async () => {
    const t = setup(); const response = await t.get('/api/users?page=2&limit=5&rol=operativo&activo=false');
    expect(response.status).toBe(200); expect(t.list).toHaveBeenCalledWith({ page: 2, limit: 5, rol: 'operativo', activo: false });
    for (const query of ['?page=0', '?limit=101', '?activo=1', '?otro=1', '?page=2147483647&limit=100']) expect((await t.get(`/api/users${query}`)).status).toBe(400);
  });
  it('consulta usuarios activos e inactivos y maneja ID inválido o ausente', async () => {
    const t = setup(); expect((await t.get('/api/users/2')).body.user.activo).toBe(true);
    t.findById.mockResolvedValueOnce({ ...user, activo: false }); expect((await t.get('/api/users/2')).body.user.activo).toBe(false);
    t.findById.mockResolvedValueOnce(null); expect((await t.get('/api/users/99')).status).toBe(404);
    expect((await t.get('/api/users/2147483648')).status).toBe(400);
  });
  it.each(['administrador', 'operativo'])('crea rol %s, normaliza y genera hash antes de transacción', async (rol) => {
    const t = setup(); const res = await t.post().send({ ...input, rol });
    expect(res.status).toBe(201); expect(res.headers['cache-control']).toBe('no-store');
    expect(t.write).toHaveBeenCalledOnce(); expect(t.insert).toHaveBeenCalledOnce();
    const record = t.insert.mock.calls[0][1]; expect(record.email).toBe('a@example.com'); expect(record.nombre).toBe('Ejemplo'); expect(record.rol).toBe(rol);
    expect(await verifyPassword(record.passwordHash, input.password)).toBe(true);
    expect(res.text).not.toContain(input.password); expect(res.text).not.toContain('passwordHash'); expect(res.text).not.toContain('$argon2');
  });
  it('rechaza CSRF y cuerpos inválidos antes de intentar insertar', async () => {
    const t = setup();
    expect((await request(t.app).post('/api/users').set('Cookie', 'tienda_session=ficticia').send(input)).status).toBe(403);
    expect((await t.post().send({ ...input, password: 'corta' })).status).toBe(400);
    expect((await t.post().send({ ...input, activo: true })).status).toBe(400);
    expect(t.write).not.toHaveBeenCalled();
  });
  it('traduce solo conflictos de correo y oculta otros errores', async () => {
    const t = setup();
    t.insert.mockRejectedValueOnce({ code: '23505', constraint: 'usuario_email_lower_uidx' });
    expect((await t.post().send(input)).status).toBe(409);
    t.insert.mockRejectedValueOnce({ code: '23505', constraint: 'otra_constraint' });
    const other = await t.post().send(input); expect(other.status).toBe(500); expect(other.text).not.toContain('otra_constraint');
  });
  it('no inserta si la revalidación administrativa falla', async () => {
    const t = setup(); t.write.mockRejectedValueOnce(new HttpError(403, 'Acceso denegado'));
    const response = await t.post().send(input); expect(response.status).toBe(403); expect(t.insert).not.toHaveBeenCalled();
  });
});

describe('repositorio de usuarios sin base real', () => {
  it('obtiene total y página con una sentencia incluso cuando la página está vacía', async () => {
    const query = vi.fn().mockResolvedValueOnce({ rows: [{ total: '3', id: null }] });
    const repo = new UsersRepository({ query } as unknown as Pool);
    expect(await repo.list({ page: 3, limit: 2, rol: 'operativo', activo: false })).toEqual({ data: [], pagination: { page: 3, limit: 2, total: 3, totalPages: 2 } });
    expect(query).toHaveBeenCalledOnce(); expect(query.mock.calls[0][1]).toEqual(['operativo', false, 2, 4]);
    expect(query.mock.calls[0][0]).toContain('LEFT JOIN LATERAL'); expect(query.mock.calls[0][0]).toContain('ORDER BY id ASC');
  });
  it('parametriza inserción y proyecta solo columnas públicas', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ ...user, password_hash: 'no-exponer' }] });
    const repo = new UsersRepository({} as Pool);
    const record = { nombre: 'Ejemplo', email: 'a@example.com', rol: 'operativo' as const, passwordHash: 'hash-ficticio' };
    expect(await repo.insert({ query } as unknown as PoolClient, record)).toEqual(user);
    expect(query.mock.calls[0][1]).toEqual(['Ejemplo', 'a@example.com', 'operativo', 'hash-ficticio']);
    expect(query.mock.calls[0][0]).not.toMatch(/SELECT \*|RETURNING \*/i);
  });
  it('revierte el alta y libera conexión si falla la inserción', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM usuario WHERE id')) return { rows: [{ id: 1, rol: 'administrador', activo: true }], rowCount: 1 };
      if (sql.includes('FROM sesion')) return { rows: [{ id: 'sesion' }], rowCount: 1 };
      if (sql.includes('INSERT INTO usuario')) throw new Error('fallo de inserción');
      return { rows: [], rowCount: 0 };
    });
    const release = vi.fn();
    const pool = { connect: vi.fn().mockResolvedValue({ query, release }) } as unknown as Pool;
    const repo = new UsersRepository(pool);
    const transaction = new AdminTransactionRepository(pool);
    await expect(transaction.write(actor, undefined, (client) => repo.insert(client, { nombre: 'A', email: 'a@example.com', rol: 'operativo', passwordHash: 'ficticio' }))).rejects.toThrow('fallo');
    expect(query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK'); expect(release).toHaveBeenCalledOnce();
  });
});
