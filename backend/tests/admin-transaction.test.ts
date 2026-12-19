import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import { AdminTransactionRepository, ADMIN_LOCK_KEY } from '../src/repositories/admin-transaction.repository';
import type { AuthIdentity } from '../src/types/auth';

const actor: AuthIdentity = { user: { id: 9, nombre: 'A', email: 'a@example.com', rol: 'administrador' }, sessionId: 'session-ficticia' };
function setup(options: { role?: string; active?: boolean; session?: boolean; valid?: boolean } = {}) {
  const query = vi.fn(async (sql: string, params?: unknown[]) => {
    if (sql.includes('FROM usuario WHERE id')) {
      const id = params![0]; return { rows: [{ id, rol: id === 9 ? options.role ?? 'administrador' : 'operativo', activo: id === 9 ? options.active ?? true : true }], rowCount: 1 };
    }
    if (sql.includes('FROM sesion') && sql.includes('FOR UPDATE')) return { rows: options.session === false ? [] : [{ id: actor.sessionId }], rowCount: options.session === false ? 0 : 1 };
    if (sql.includes('FROM sesion')) return { rows: options.valid === false ? [] : [{ id: actor.sessionId }], rowCount: options.valid === false ? 0 : 1 };
    if (sql.includes('count(*)')) return { rows: [{ total: '2' }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  const release = vi.fn();
  const repo = new AdminTransactionRepository({ connect: vi.fn().mockResolvedValue({ query, release }) } as unknown as Pool);
  return { repo, query, release };
}
describe('transacción administrativa', () => {
  it('adquiere advisory, usuarios ordenados y sesión; verifica vigencia tras el bloqueo y confirma', async () => {
    const { repo, query, release } = setup();
    const output = await repo.write(actor, 3, async (client, users) => {
      expect([...users.keys()]).toEqual([3, 9]);
      return repo.countActiveAdministrators(client);
    });
    expect(output).toBe(2);
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      'BEGIN ISOLATION LEVEL READ COMMITTED', 'SELECT pg_advisory_xact_lock($1, $2)',
      expect.stringContaining('FROM usuario'), expect.stringContaining('FROM usuario'),
      expect.stringContaining('FOR UPDATE'), expect.stringContaining('clock_timestamp()'),
      expect.stringContaining('count(*)'), 'COMMIT',
    ]);
    expect(query.mock.calls[1][1]).toEqual([...ADMIN_LOCK_KEY]);
    expect(query.mock.calls[2][1]).toEqual([3]); expect(query.mock.calls[3][1]).toEqual([9]);
    expect(release).toHaveBeenCalledOnce();
  });
  it('bloquea una sola vez cuando actor y objetivo coinciden', async () => {
    const { repo, query } = setup();
    await repo.write(actor, 9, async () => undefined);
    expect(query.mock.calls.filter(([sql]) => sql.includes('FROM usuario WHERE id'))).toHaveLength(1);
  });
  it.each([{ active: false }, { role: 'operativo' }, { session: false }, { valid: false }])('rechaza la revalidación y revierte', async (options) => {
    const { repo, query, release } = setup(options); const action = vi.fn();
    await expect(repo.write(actor, 3, action)).rejects.toMatchObject({ status: options.role ? 403 : 401 });
    expect(action).not.toHaveBeenCalled(); expect(query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK'); expect(release).toHaveBeenCalledOnce();
  });
  it('hace rollback y libera la conexión ante un error de la operación', async () => {
    const { repo, query, release } = setup();
    await expect(repo.write(actor, undefined, async () => { throw new Error('fallo'); })).rejects.toThrow('fallo');
    expect(query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK'); expect(release).toHaveBeenCalledOnce();
  });
});
