import { beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app';
import { HealthService } from '../src/services/health.service';
import { AuthService } from '../src/services/auth.service';
import { AuthRepository, type UserRecord } from '../src/repositories/auth.repository';
import { Tokens } from '../src/utils/token';
import { hashPassword } from '../src/utils/password';

const origin = 'http://localhost:5173';
const pass = 'contraseña ficticia segura';
const config = { secret: Buffer.alloc(32, 7).toString('base64url'), issuer: 'test-api', audience: 'test-web', expiresInMinutes: 30 };
let hash: string;
beforeAll(async () => { hash = await hashPassword(pass); });

function setup(production = false) {
  const users: UserRecord[] = [
    { id: 1, nombre: 'Admin', email: 'admin@example.com', rol: 'administrador', activo: true, password_hash: hash },
    { id: 2, nombre: 'Operativo', email: 'op@example.com', rol: 'operativo', activo: true, password_hash: hash },
  ];
  const sessions = new Map<string, { userId: number; expires: Date; revoked: boolean }>();
  const repo = {
    transaction: async (fn: (c: unknown) => Promise<unknown>) => fn({}),
    lockByEmail: async (_: unknown, email: string) => users.find(u => u.email === email),
    lockById: async (_: unknown, id: number) => users.find(u => u.id === id),
    createSession: async (_: unknown, id: string, userId: number, expires: Date) => { sessions.set(id, { userId, expires, revoked: false }); },
    identity: async (userId: number, id: string) => {
      const s = sessions.get(id); const u = users.find(x => x.id === userId && x.activo);
      return s && u && s.userId === userId && !s.revoked && s.expires > new Date() ? { user: { id: u.id, nombre: u.nombre, email: u.email, rol: u.rol }, sessionId: id } : null;
    },
    revoke: async (userId: number, id: string) => { const s = sessions.get(id); if (s && s.userId === userId) s.revoked = true; },
    validSession: async (_: unknown, userId: number, id: string) => { const s = sessions.get(id); return !!s && s.userId === userId && !s.revoked && s.expires > new Date(); },
    updatePasswordAndRevoke: async (_: unknown, userId: number, nextHash: string) => { users.find(u => u.id === userId)!.password_hash = nextHash; for (const s of sessions.values()) if (s.userId === userId) s.revoked = true; },
  };
  const tokens = new Tokens(config);
  const auth = new AuthService(repo as unknown as AuthRepository, tokens, 30);
  const app = createApp(new HealthService({ check: vi.fn() }), [origin], auth, production);
  const login = (email = 'admin@example.com') => request(app).post('/api/auth/login').set('Origin', origin).send({ email, password: pass });
  return { app, users, sessions, tokens, repo, login };
}

describe('autenticación', () => {
  it.each(['admin@example.com', 'op@example.com'])('inicia sesión sin exponer secretos: %s', async (email) => {
    const { login } = setup(true);
    const res = await login(email);
    expect(res.status).toBe(200);
    expect(res.body.user.rol).toBe(email.startsWith('admin') ? 'administrador' : 'operativo');
    expect(res.text).not.toContain('password_hash');
    expect(res.text).not.toContain('$argon2');
    expect(res.text).not.toContain('eyJ');
    expect(res.headers['cache-control']).toBe('no-store');
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/i); expect(cookie).toMatch(/Secure/i); expect(cookie).toMatch(/SameSite=Lax/i);
  });
  it('rechaza incorrectas, inexistentes e inactivas de forma genérica', async () => {
    const t = setup(); t.users[1].activo = false;
    const a = await request(t.app).post('/api/auth/login').set('Origin', origin).send({ email: 'admin@example.com', password: 'incorrecta' });
    const b = await t.login('ausente@example.com'); const c = await t.login('op@example.com');
    for (const r of [a, b, c]) { expect(r.status).toBe(401); expect(r.body).toEqual(a.body); }
  });
  it('normaliza el correo y usa el rol y estado vigentes', async () => {
    const t = setup(); const res = await t.login('  ADMIN@EXAMPLE.COM  ');
    expect(res.status).toBe(200);
    const cookie = res.headers['set-cookie'][0].split(';')[0];
    t.users[0].rol = 'operativo';
    expect((await request(t.app).get('/api/auth/me').set('Cookie', cookie)).body.user.rol).toBe('operativo');
    t.users[0].activo = false;
    expect((await request(t.app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
  });
  it('valida entrada estricta y origen en operaciones sensibles', async () => {
    const t = setup();
    expect((await request(t.app).post('/api/auth/login').send({})).status).toBe(403);
    expect((await request(t.app).post('/api/auth/logout').set('Origin', 'null')).status).toBe(403);
    expect((await request(t.app).patch('/api/auth/password').set('Origin', 'http://otro')).status).toBe(403);
    expect((await request(t.app).post('/api/auth/login').set('Origin', origin).send({ email: 'mal', password: pass })).status).toBe(400);
    expect((await request(t.app).post('/api/auth/login').set('Origin', origin).send({ email: 'admin@example.com', password: pass, rol: 'administrador' })).status).toBe(400);
  });
  it('consulta me y rechaza token manipulado, expirado y sesión inválida', async () => {
    const t = setup(); const res = await t.login(); const cookie = res.headers['set-cookie'][0].split(';')[0];
    expect((await request(t.app).get('/api/auth/me').set('Cookie', cookie)).body.user.id).toBe(1);
    expect((await request(t.app).get('/api/auth/me').set('Cookie', cookie + 'x')).status).toBe(401);
    const id = [...t.sessions.keys()][0]; const s = t.sessions.get(id)!;
    s.userId = 2; expect((await request(t.app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
    s.userId = 1; s.expires = new Date(0); expect((await request(t.app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
    s.expires = new Date(Date.now() + 60000); s.revoked = true; expect((await request(t.app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
    t.sessions.delete(id); expect((await request(t.app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
    const expired = jwt.sign({ sub: '1', jti: id, iat: 1, exp: 2, iss: config.issuer, aud: config.audience }, Buffer.from(config.secret, 'base64url'));
    expect((await request(t.app).get('/api/auth/me').set('Cookie', `tienda_session=${expired}`)).status).toBe(401);
    const wrongIssuer = jwt.sign({ sub: '1', jti: id, iss: 'otro', aud: config.audience }, Buffer.from(config.secret, 'base64url'), { expiresIn: 60 });
    expect((await request(t.app).get('/api/auth/me').set('Cookie', `tienda_session=${wrongIssuer}`)).status).toBe(401);
  });
  it('logout revoca la sesión, limpia la cookie y es idempotente', async () => {
    const t = setup(); const res = await t.login(); const cookie = res.headers['set-cookie'][0].split(';')[0];
    const out = await request(t.app).post('/api/auth/logout').set('Origin', origin).set('Cookie', cookie);
    expect(out.status).toBe(204); expect(String(out.headers['set-cookie'])).toMatch(/HttpOnly.*SameSite=Lax/i);
    expect((await request(t.app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
    expect((await request(t.app).post('/api/auth/logout').set('Origin', origin).set('Cookie', cookie)).status).toBe(204);
  });
  it('cambia contraseña y revoca todas las sesiones del usuario', async () => {
    const t = setup(); const a = await t.login(); const b = await t.login(); const cookie = a.headers['set-cookie'][0].split(';')[0];
    const change = await request(t.app).patch('/api/auth/password').set('Origin', origin).set('Cookie', cookie).send({ currentPassword: pass, newPassword: 'otra contraseña ficticia segura' });
    expect(change.status).toBe(204);
    expect((await request(t.app).get('/api/auth/me').set('Cookie', b.headers['set-cookie'][0].split(';')[0])).status).toBe(401);
  });
  it('rechaza contraseña actual incorrecta, reutilizada o demasiado corta', async () => {
    const t = setup(); const a = await t.login(); const cookie = a.headers['set-cookie'][0].split(';')[0];
    const change = (currentPassword: string, newPassword: string) => request(t.app).patch('/api/auth/password').set('Origin', origin).set('Cookie', cookie).send({ currentPassword, newPassword });
    expect((await change('incorrecta', 'otra contraseña ficticia segura')).status).toBe(401);
    expect((await change(pass, pass)).status).toBe(400);
    expect((await change(pass, 'corta')).status).toBe(400);
    expect((await request(t.app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(200);
  });
  it('logout no revoca sesiones de otro usuario y no oculta fallas de base', async () => {
    const t = setup(); const a = await t.login(); const b = await t.login('op@example.com');
    const cookie = a.headers['set-cookie'][0].split(';')[0]; const other = b.headers['set-cookie'][0].split(';')[0];
    await request(t.app).post('/api/auth/logout').set('Origin', origin).set('Cookie', cookie);
    expect((await request(t.app).get('/api/auth/me').set('Cookie', other)).status).toBe(200);
    t.repo.revoke = async () => { throw new Error('detalle sensible'); };
    const failed = await request(t.app).post('/api/auth/logout').set('Origin', origin).set('Cookie', other);
    expect(failed.status).toBe(500); expect(failed.text).not.toContain('detalle sensible');
  });
  it('limita intentos de login', async () => {
    const t = setup();
    for (let i = 0; i < 10; i++) await request(t.app).post('/api/auth/login').set('Origin', origin).send({});
    expect((await request(t.app).post('/api/auth/login').set('Origin', origin).send({})).status).toBe(429);
  });
});

describe('transacciones', () => {
  it('hace rollback y libera la conexión cuando ocurre un error', async () => {
    const query = vi.fn().mockResolvedValue(undefined); const release = vi.fn();
    const repo = new AuthRepository({ connect: vi.fn().mockResolvedValue({ query, release }) } as never);
    await expect(repo.transaction(async () => { throw new Error('fallo'); })).rejects.toThrow('fallo');
    expect(query.mock.calls.map(c => c[0])).toEqual(['BEGIN', 'ROLLBACK']); expect(release).toHaveBeenCalledOnce();
  });
  it('revierte actualización de hash si falla la revocación', async () => {
    const query = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('fallo')).mockResolvedValueOnce(undefined);
    const release = vi.fn();
    const repo = new AuthRepository({ connect: vi.fn().mockResolvedValue({ query, release }) } as never);
    await expect(repo.transaction(client => repo.updatePasswordAndRevoke(client, 1, 'hash-ficticio'))).rejects.toThrow('fallo');
    expect(query.mock.calls.map(c => c[0])).toEqual(['BEGIN', expect.stringContaining('UPDATE usuario'), expect.stringContaining('UPDATE sesion'), 'ROLLBACK']);
    expect(release).toHaveBeenCalledOnce();
  });
});
