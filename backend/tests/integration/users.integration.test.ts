import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import request from 'supertest';
import { openGuarded, verifyIdentity } from './guards';
import { createApp } from '../../src/app';
import { HealthService } from '../../src/services/health.service';
import { AuthService } from '../../src/services/auth.service';
import { AuthRepository } from '../../src/repositories/auth.repository';
import { UsersRepository } from '../../src/repositories/users.repository';
import { AdminTransactionRepository } from '../../src/repositories/admin-transaction.repository';
import { UsersService } from '../../src/services/users.service';
import { Tokens } from '../../src/utils/token';
import { hashPassword, verifyPassword } from '../../src/utils/password';
import { initializeFirstAdmin } from '../../src/services/bootstrap-admin.service';
import { BootstrapAdminRepository } from '../../src/repositories/bootstrap-admin.repository';

type Guarded = Awaited<ReturnType<typeof openGuarded>>;
const origin = 'http://integration.invalid';
const fixturePrefix = 'tfi-integration-';
const fixtureSuffix = '@integration.invalid';
const fixturePattern = '^tfi-integration-[a-f0-9]{16}-(a|b)@integration[.]invalid$';
const runName = randomBytes(8).toString('hex');
const tokens = new Tokens({ secret: randomBytes(32).toString('base64url'), issuer: 'integration', audience: 'integration', expiresInMinutes: 30 });
let exclusive: Guarded; let fixture: Guarded; let appA: Guarded; let appB: Guarded; let observer: Guarded;
let idA: number; let idB: number; let sessionA: string; let sessionB: string; let cookieA: string; let cookieB: string;

// Los clientes están fijados a una sola conexión validada; release solo devuelve
// el control al adaptador. La conexión física se cierra al finalizar la suite.
function poolFor(connection: Guarded): Pool {
  const client = connection.client;
  return {
    query: client.query.bind(client),
    connect: async () => ({ query: client.query.bind(client), release: () => undefined }),
  } as unknown as Pool;
}
function appFor(connection: Guarded) {
  const pool = poolFor(connection);
  const auth = new AuthService(new AuthRepository(pool), tokens, 30);
  return createApp(new HealthService({ check: async () => undefined }), [origin], auth, false, new UsersService(new UsersRepository(pool), new AdminTransactionRepository(pool)));
}
const cookieFor = (id: number, session: string) => {
  const now = Math.floor(Date.now() / 1000);
  return `tienda_session=${tokens.issue(id, session, now, now + 1800)}`;
};
async function safeFixture() {
  await verifyIdentity(fixture.client, fixture.config, 'fixture');
  await verifyIdentity(exclusive.client, exclusive.config, 'fixture');
  const lock = await exclusive.client.query<{ held: boolean }>("SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND classid = 172 AND objid = 2 AND objsubid = 2 AND mode = 'ExclusiveLock' AND granted) AS held");
  if (!lock.rows[0]?.held) throw new Error('La suite perdió su bloqueo exclusivo');
}
async function clean() {
  await safeFixture();
  await fixture.client.query('DROP TRIGGER IF EXISTS tfi_integration_fail_revoke ON public.sesion');
  await fixture.client.query('DROP FUNCTION IF EXISTS public.tfi_integration_fail_revoke()');
  await fixture.client.query('DELETE FROM public.sesion WHERE usuario_id IN (SELECT id FROM public.usuario WHERE email ~ $1)', [fixturePattern]);
  await fixture.client.query('DELETE FROM public.usuario WHERE email ~ $1', [fixturePattern]);
}
async function newSession(userId: number) {
  const id = randomUUID();
  await safeFixture();
  await fixture.client.query("INSERT INTO public.sesion (id, usuario_id, creado_en, expira_en) VALUES ($1, $2, clock_timestamp() - interval '10 seconds', clock_timestamp() + interval '30 minutes')", [id, userId]);
  return id;
}
async function waitBlocked(pid: number) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const r = await observer.client.query<{ wait_event: string | null; blockers: number[] }>(
      'SELECT wait_event, pg_blocking_pids(pid) AS blockers FROM pg_stat_activity WHERE pid = $1', [pid],
    );
    if (r.rows[0]?.wait_event === 'advisory' && r.rows[0].blockers.length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('No se observó la espera por advisory lock');
}
async function waitRowBlocked(target: number, blocker: number) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const r = await observer.client.query<{ wait_event_type: string | null; blockers: number[] }>('SELECT wait_event_type, pg_blocking_pids(pid) AS blockers FROM pg_stat_activity WHERE pid = $1', [target]);
    if (r.rows[0]?.wait_event_type === 'Lock' && r.rows[0].blockers.includes(blocker)) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('No se observó el bloqueo de fila esperado');
}
async function state() {
  await safeFixture();
  const users = await fixture.client.query('SELECT id, rol, activo FROM public.usuario WHERE id = ANY($1::int[]) ORDER BY id', [[idA, idB]]);
  const sessions = await fixture.client.query('SELECT id, usuario_id, revocado_en IS NOT NULL AS revocada FROM public.sesion WHERE usuario_id = ANY($1::int[]) ORDER BY id', [[idA, idB]]);
  return { users: users.rows, sessions: sessions.rows };
}
async function pid(c: Guarded): Promise<number> { return (await c.client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0].pid; }
async function acquireBlock() { await safeFixture(); await fixture.client.query('BEGIN'); await fixture.client.query('SELECT pg_advisory_xact_lock($1, $2)', [172, 1]); }
async function releaseBlock(commit: boolean) { await fixture.client.query(commit ? 'COMMIT' : 'ROLLBACK'); }

beforeAll(async () => {
  // openGuarded valida cada conexión antes de usarla, sin leer .env.
  try {
    exclusive = await openGuarded(process.env, 'fixture', `tfi-exclusivo-${runName}`);
    const lock = await exclusive.client.query<{ acquired: boolean }>('SELECT pg_try_advisory_lock($1, $2) AS acquired', [172, 2]);
    if (!lock.rows[0].acquired) throw new Error('Otra suite de integración está en ejecución');
    fixture = await openGuarded(process.env, 'fixture', `tfi-fixture-${runName}`);
    appA = await openGuarded(process.env, 'app', `tfi-a-${runName}`);
    appB = await openGuarded(process.env, 'app', `tfi-b-${runName}`);
    observer = await openGuarded(process.env, 'app', `tfi-observer-${runName}`);
    await clean();
    const remaining = await fixture.client.query<{ total: string }>('SELECT count(*)::text AS total FROM public.usuario');
    if (remaining.rows[0]?.total !== '0') throw new Error('La base de integración contiene usuarios ajenos a la suite');
  } catch (error) {
    for (const c of [observer, appB, appA, fixture, exclusive]) if (c) await c.close().catch(() => undefined);
    throw error;
  }
});

describe('inicialización del primer administrador con PostgreSQL aislado', () => {
  const bootstrapInput = (letter: 'a' | 'b') => ({
    nombre: 'Administrador de integración', email: `${fixturePrefix}${runName}-${letter}${fixtureSuffix}`,
    password: 'contraseña ficticia de integración', confirmation: 'contraseña ficticia de integración',
  });
  const init = (connection: Guarded, letter: 'a' | 'b') => initializeFirstAdmin(new BootstrapAdminRepository(poolFor(connection)), bootstrapInput(letter));
  it('crea un administrador sin sesiones y rechaza una segunda inicialización', async () => {
    await clean();
    expect(await init(appA, 'a')).toBe(true);
    expect(await init(appA, 'b')).toBe(false);
    await safeFixture();
    const users = await fixture.client.query('SELECT nombre, email, rol, activo FROM public.usuario');
    expect(users.rows).toEqual([{ nombre: 'Administrador de integración', email: bootstrapInput('a').email, rol: 'administrador', activo: true }]);
    expect((await fixture.client.query<{ total: string }>('SELECT count(*)::text AS total FROM public.sesion')).rows[0].total).toBe('0');
  });
  it.each(['administrador activo', 'administrador inactivo', 'operativo'])('rechaza un usuario existente: %s', async (kind) => {
    await safeFixture();
    await fixture.client.query('DELETE FROM public.sesion WHERE usuario_id = $1', [idB]);
    await fixture.client.query('DELETE FROM public.usuario WHERE id = $1', [idB]);
    if (kind === 'administrador inactivo') await fixture.client.query('UPDATE public.usuario SET activo = false WHERE id = $1', [idA]);
    if (kind === 'operativo') await fixture.client.query("UPDATE public.usuario SET rol = 'operativo' WHERE id = $1", [idA]);
    expect(await init(appA, 'b')).toBe(false);
    expect((await fixture.client.query<{ total: string }>('SELECT count(*)::text AS total FROM public.usuario')).rows[0].total).toBe('1');
  });
  it('serializa dos inicializaciones concurrentes', async () => {
    await clean();
    const pidA = await pid(appA); const pidB = await pid(appB);
    await acquireBlock();
    const first = init(appA, 'a'); const second = init(appB, 'b');
    try { await Promise.all([waitBlocked(pidA), waitBlocked(pidB)]); }
    catch (error) { await releaseBlock(false); await Promise.allSettled([first, second]); throw error; }
    await releaseBlock(true);
    expect((await Promise.all([first, second])).sort()).toEqual([false, true]);
    await safeFixture();
    expect((await fixture.client.query<{ total: string }>('SELECT count(*)::text AS total FROM public.usuario')).rows[0].total).toBe('1');
    expect((await fixture.client.query<{ total: string }>('SELECT count(*)::text AS total FROM public.sesion')).rows[0].total).toBe('0');
  });
});
beforeEach(async () => {
  await clean();
  const hash = await hashPassword('contraseña ficticia de integración');
  await safeFixture();
  const emailA = `${fixturePrefix}${runName}-a${fixtureSuffix}`;
  const emailB = `${fixturePrefix}${runName}-b${fixtureSuffix}`;
  const result = await fixture.client.query<{ id: number; email: string }>(
    "INSERT INTO public.usuario (nombre, email, password_hash, rol) VALUES ('Integración A', $1, $3, 'administrador'), ('Integración B', $2, $3, 'administrador') RETURNING id, email",
    [emailA, emailB, hash],
  );
  const rowA = result.rows.find((u) => u.email === emailA); const rowB = result.rows.find((u) => u.email === emailB);
  if (!rowA || !rowB) throw new Error('No se pudieron preparar usuarios ficticios');
  idA = rowA.id; idB = rowB.id;
  sessionA = await newSession(idA); await newSession(idA);
  sessionB = await newSession(idB); await newSession(idB);
  cookieA = cookieFor(idA, sessionA); cookieB = cookieFor(idB, sessionB);
});
afterEach(async () => { await fixture.client.query('ROLLBACK').catch(() => undefined); await clean(); });
afterAll(async () => {
  try { if (fixture) await clean(); }
  finally { for (const c of [observer, appB, appA, fixture, exclusive]) if (c) await c.close(); }
});

describe('usuarios con PostgreSQL aislado', () => {
  it.each(['status', 'rol'])('protege el último administrador: %s', async (kind) => {
    await safeFixture();
    await fixture.client.query("UPDATE public.usuario SET activo = false WHERE id = $1", [idB]);
    const before = await state();
    const response = kind === 'status'
      ? await request(appFor(appA)).patch(`/api/users/${idA}/status`).set('Origin', origin).set('Cookie', cookieA).send({ activo: false })
      : await request(appFor(appA)).patch(`/api/users/${idA}`).set('Origin', origin).set('Cookie', cookieA).send({ rol: 'operativo' });
    expect(response.status).toBe(409); expect(await state()).toEqual(before);
  });
  it.each(['status', 'rol'])('permite cambio propio con otro administrador: %s', async (kind) => {
    const response = kind === 'status'
      ? await request(appFor(appA)).patch(`/api/users/${idA}/status`).set('Origin', origin).set('Cookie', cookieA).send({ activo: false })
      : await request(appFor(appA)).patch(`/api/users/${idA}`).set('Origin', origin).set('Cookie', cookieA).send({ rol: 'operativo' });
    expect(response.status).toBe(200);
    const snapshot = await state();
    expect(snapshot.users.filter((u) => u.rol === 'administrador' && u.activo)).toHaveLength(1);
    expect(snapshot.sessions.filter((s) => s.usuario_id === idA).every((s) => s.revocada)).toBe(true);
    expect((await request(appFor(appA)).get('/api/auth/me').set('Cookie', cookieA)).status).toBe(401);
  });
  it.each(['status', 'rol'])('serializa solicitudes concurrentes: %s', async (kind) => {
    const pidA = await pid(appA); const pidB = await pid(appB);
    await acquireBlock();
    const route = (id: number) => kind === 'status' ? `/api/users/${id}/status` : `/api/users/${id}`;
    const body = kind === 'status' ? { activo: false } : { rol: 'operativo' };
    const p1 = Promise.resolve(request(appFor(appA)).patch(route(idA)).set('Origin', origin).set('Cookie', cookieA).send(body));
    const p2 = Promise.resolve(request(appFor(appB)).patch(route(idB)).set('Origin', origin).set('Cookie', cookieB).send(body));
    try { await Promise.all([waitBlocked(pidA), waitBlocked(pidB)]); }
    catch (error) { await releaseBlock(false); await Promise.allSettled([p1, p2]); throw error; }
    await releaseBlock(true);
    const responses = await Promise.all([p1, p2]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    const snapshot = await state(); expect(snapshot.users.filter((u) => u.rol === 'administrador' && u.activo)).toHaveLength(1);
    const winner = responses[0].status === 200 ? idA : idB; const loser = winner === idA ? idB : idA;
    expect(snapshot.sessions.filter((s) => s.usuario_id === winner).every((s) => s.revocada)).toBe(true);
    expect(snapshot.sessions.filter((s) => s.usuario_id === loser).every((s) => !s.revocada)).toBe(true);
  });
  it('revierte usuario y varias sesiones cuando falla la revocación', async () => {
    const before = await state(); expect(before.sessions.filter((s) => s.usuario_id === idB)).toHaveLength(2);
    await safeFixture();
    await fixture.client.query("CREATE FUNCTION public.tfi_integration_fail_revoke() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo de integración'; END $$");
    await fixture.client.query(`CREATE TRIGGER tfi_integration_fail_revoke BEFORE UPDATE OF revocado_en ON public.sesion FOR EACH ROW WHEN (OLD.usuario_id = ${Number(idB)}) EXECUTE FUNCTION public.tfi_integration_fail_revoke()`);
    const response = await request(appFor(appA)).patch(`/api/users/${idB}/status`).set('Origin', origin).set('Cookie', cookieA).send({ activo: false });
    expect(response.status).toBe(500); expect(await state()).toEqual(before);
  });
  it.each(['rol', 'estado', 'revocada', 'expirada'])('revalida actor después de esperar: %s', async (kind) => {
    const appPid = await pid(appA); await acquireBlock();
    const pending = Promise.resolve(request(appFor(appA)).patch(`/api/users/${idB}`).set('Origin', origin).set('Cookie', cookieA).send({ nombre: 'No debe cambiar' }));
    try {
      await waitBlocked(appPid);
      await safeFixture();
      if (kind === 'rol') await fixture.client.query("UPDATE public.usuario SET rol = 'operativo' WHERE id = $1", [idA]);
      if (kind === 'estado') await fixture.client.query('UPDATE public.usuario SET activo = false WHERE id = $1', [idA]);
      if (kind === 'revocada') await fixture.client.query('UPDATE public.sesion SET revocado_en = clock_timestamp() WHERE id = $1', [sessionA]);
      if (kind === 'expirada') await fixture.client.query("UPDATE public.sesion SET expira_en = clock_timestamp() - interval '1 second' WHERE id = $1", [sessionA]);
      await releaseBlock(true);
    } catch (error) { await releaseBlock(false); await pending.catch(() => undefined); throw error; }
    const response = await pending; expect(response.status).toBe(kind === 'rol' ? 403 : 401);
    await safeFixture(); const target = await fixture.client.query<{ nombre: string }>('SELECT nombre FROM public.usuario WHERE id = $1', [idB]);
    expect(target.rows[0].nombre).toBe('Integración B');
  });
  it('rechaza una sesión que vence naturalmente durante la espera', async () => {
    await safeFixture();
    await fixture.client.query("UPDATE public.sesion SET expira_en = clock_timestamp() + interval '5 seconds' WHERE id = $1", [sessionA]);
    const appPid = await pid(appA); await acquireBlock();
    const pending = Promise.resolve(request(appFor(appA)).patch(`/api/users/${idB}`).set('Origin', origin).set('Cookie', cookieA).send({ nombre: 'No debe cambiar' }));
    try {
      await waitBlocked(appPid);
      const deadline = Date.now() + 8000;
      let expired = false;
      while (Date.now() < deadline) {
        const result = await fixture.client.query<{ expired: boolean }>('SELECT expira_en <= clock_timestamp() AS expired FROM public.sesion WHERE id = $1', [sessionA]);
        if (result.rows[0]?.expired) { expired = true; break; }
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      if (!expired) throw new Error('No se observó el vencimiento natural');
      await releaseBlock(true);
    } catch (error) { await releaseBlock(false); await pending.catch(() => undefined); throw error; }
    expect((await pending).status).toBe(401);
    await safeFixture();
    expect((await fixture.client.query<{ nombre: string }>('SELECT nombre FROM public.usuario WHERE id = $1', [idB])).rows[0].nombre).toBe('Integración B');
  });
});

describe('concurrencia entre logout y cambio de contraseña', () => {
  const oldPassword = 'contraseña ficticia de integración';
  const newPassword = 'nueva contraseña ficticia segura';
  const change = () => Promise.resolve(request(appFor(appA)).patch('/api/auth/password').set('Origin', origin).set('Cookie', cookieA).send({ currentPassword: oldPassword, newPassword }));
  const logout = () => Promise.resolve(request(appFor(appB)).post('/api/auth/logout').set('Origin', origin).set('Cookie', cookieA));
  async function passwordHash() {
    await safeFixture();
    return (await fixture.client.query<{ password_hash: string }>('SELECT password_hash FROM public.usuario WHERE id = $1', [idA])).rows[0].password_hash;
  }
  async function sessionsA() {
    await safeFixture();
    return (await fixture.client.query<{ id: string; revocada: boolean }>('SELECT id, revocado_en IS NOT NULL AS revocada FROM public.sesion WHERE usuario_id = $1 ORDER BY id', [idA])).rows;
  }
  it('rechaza el cambio si logout revoca primero', async () => {
    const before = await passwordHash(); const fixturePid = await pid(fixture); const aPid = await pid(appA); const bPid = await pid(appB);
    await safeFixture(); await fixture.client.query('BEGIN');
    await fixture.client.query('SELECT id FROM public.sesion WHERE id = $1 FOR UPDATE', [sessionA]);
    const out = logout(); let pending: ReturnType<typeof change> | undefined;
    try {
      await waitRowBlocked(bPid, fixturePid);
      pending = change();
      // El cambio puede esperar indirectamente detrás del logout en la cola.
      await waitRowBlocked(aPid, bPid);
      await fixture.client.query('COMMIT');
      expect((await out).status).toBe(204); expect((await pending).status).toBe(401);
    } finally { await fixture.client.query('ROLLBACK').catch(() => undefined); await Promise.allSettled([out, ...(pending ? [pending] : [])]); }
    expect((await passwordHash()) === before).toBe(true);
    const sessions = await sessionsA(); expect(sessions.filter((s) => s.revocada)).toHaveLength(1);
  });
  it('permite terminar el cambio que bloqueó primero y logout es idempotente', async () => {
    const before = await passwordHash(); const sessions = await sessionsA(); const other = sessions.find((s) => s.id !== sessionA)!;
    const fixturePid = await pid(fixture); const aPid = await pid(appA); const bPid = await pid(appB);
    await safeFixture(); await fixture.client.query('BEGIN'); await fixture.client.query('SELECT id FROM public.sesion WHERE id = $1 FOR UPDATE', [other.id]);
    const pending = change(); let out: ReturnType<typeof logout> | undefined;
    try {
      await waitRowBlocked(aPid, fixturePid);
      out = logout(); await waitRowBlocked(bPid, aPid);
      await fixture.client.query('COMMIT');
      expect((await pending).status).toBe(204); expect((await out).status).toBe(204);
    } finally { await fixture.client.query('ROLLBACK').catch(() => undefined); await Promise.allSettled([pending, ...(out ? [out] : [])]); }
    const after = await passwordHash(); expect(after !== before).toBe(true); expect(await verifyPassword(after, newPassword)).toBe(true);
    expect((await sessionsA()).every((s) => s.revocada)).toBe(true);
  });
  it('rechaza si la sesión vence naturalmente mientras espera el bloqueo', async () => {
    const before = await passwordHash(); await safeFixture();
    await fixture.client.query("UPDATE public.sesion SET expira_en = clock_timestamp() + interval '5 seconds' WHERE id = $1", [sessionA]);
    const fixturePid = await pid(fixture); const aPid = await pid(appA);
    await fixture.client.query('BEGIN'); await fixture.client.query('SELECT id FROM public.sesion WHERE id = $1 FOR UPDATE', [sessionA]);
    const pending = change();
    try {
      await waitRowBlocked(aPid, fixturePid);
      const deadline = Date.now() + 8000; let expired = false;
      while (Date.now() < deadline) {
        if ((await fixture.client.query<{ expired: boolean }>('SELECT expira_en <= clock_timestamp() AS expired FROM public.sesion WHERE id = $1', [sessionA])).rows[0].expired) { expired = true; break; }
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      if (!expired) throw new Error('No se observó el vencimiento');
      await fixture.client.query('COMMIT'); expect((await pending).status).toBe(401);
    } finally { await fixture.client.query('ROLLBACK').catch(() => undefined); await Promise.allSettled([pending]); }
    expect((await passwordHash()) === before).toBe(true); expect((await sessionsA()).every((s) => !s.revocada)).toBe(true);
  });
  it('revierte hash y sesiones si falla la revocación', async () => {
    const before = await passwordHash(); const sessions = await sessionsA(); expect(sessions).toHaveLength(2); await safeFixture();
    await fixture.client.query("CREATE FUNCTION public.tfi_integration_fail_revoke() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo de integración'; END $$");
    await fixture.client.query(`CREATE TRIGGER tfi_integration_fail_revoke BEFORE UPDATE OF revocado_en ON public.sesion FOR EACH ROW WHEN (OLD.usuario_id = ${Number(idA)}) EXECUTE FUNCTION public.tfi_integration_fail_revoke()`);
    expect((await change()).status).toBe(500); expect((await passwordHash()) === before).toBe(true); expect(await sessionsA()).toEqual(sessions);
  });
});
