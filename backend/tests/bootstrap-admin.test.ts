import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import { initializeFirstAdmin } from '../src/services/bootstrap-admin.service';
import { runBootstrapAdmin } from '../src/cli/bootstrap-admin-runner';
import { verifyPassword } from '../src/utils/password';
import type { NewUserRecord } from '../src/repositories/users.repository';

const input = { nombre: '  Administrador  ', email: '  ADMIN@EXAMPLE.COM ', password: 'contraseña ficticia segura', confirmation: 'contraseña ficticia segura' };

function fakePool(occupied: boolean, failInsert = false) {
  const query = vi.fn(async (sql: string) => {
    if (sql.includes('SELECT EXISTS')) return { rows: [{ occupied }] };
    if (sql.includes('INSERT INTO usuario')) {
      if (failInsert) throw new Error('detalle interno ficticio');
      return { rows: [{ id: 1, nombre: 'Administrador', email: 'admin@example.com', rol: 'administrador', activo: true, creado_en: '2026-01-01T00:00:00.000000' }] };
    }
    return { rows: [] };
  });
  const release = vi.fn(); const end = vi.fn(async () => undefined);
  const pool = { connect: vi.fn(async () => ({ query, release })), end } as unknown as Pool;
  return { pool, query, release, end };
}

describe('inicialización del primer administrador', () => {
  it('normaliza y genera un hash Argon2id antes de crear', async () => {
    const createIfEmpty = vi.fn(async (_user: NewUserRecord) => true);
    expect(await initializeFirstAdmin({ createIfEmpty }, input)).toBe(true);
    const user = createIfEmpty.mock.calls[0][0];
    expect(user).toMatchObject({ nombre: 'Administrador', email: 'admin@example.com', rol: 'administrador' });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(user.passwordHash, input.password)).toBe(true);
  });
  it.each([{ ...input, nombre: ' ' }, { ...input, email: 'inválido' }, { ...input, password: 'corta', confirmation: 'corta' }, { ...input, confirmation: 'otra contraseña ficticia' }])('rechaza entrada inválida', async (value) => {
    const createIfEmpty = vi.fn();
    await expect(initializeFirstAdmin({ createIfEmpty }, value)).rejects.toThrow();
    expect(createIfEmpty).not.toHaveBeenCalled();
  });
  it('inserta con bloqueo y confirma antes de liberar y cerrar', async () => {
    const f = fakePool(false);
    expect(await runBootstrapAdmin(f.pool, input)).toBe(true);
    expect(f.query.mock.calls.map((call) => call[0])).toEqual([
      'BEGIN ISOLATION LEVEL READ COMMITTED', 'SELECT pg_advisory_xact_lock($1, $2)', 'SELECT EXISTS (SELECT id FROM usuario) AS occupied', expect.stringContaining('INSERT INTO usuario'), 'COMMIT',
    ]);
    expect(f.release).toHaveBeenCalledOnce(); expect(f.end).toHaveBeenCalledOnce();
  });
  it.each(['administrador activo', 'administrador inactivo', 'operativo'])('rechaza cualquier usuario existente: %s', async () => {
    const f = fakePool(true);
    expect(await runBootstrapAdmin(f.pool, input)).toBe(false);
    expect(f.query.mock.calls.some((call) => call[0].includes('INSERT INTO usuario'))).toBe(false);
    expect(f.release).toHaveBeenCalledOnce(); expect(f.end).toHaveBeenCalledOnce();
  });
  it('revierte y cierra ante error de inserción', async () => {
    const f = fakePool(false, true);
    await expect(runBootstrapAdmin(f.pool, input)).rejects.toThrow();
    expect(f.query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK');
    expect(f.release).toHaveBeenCalledOnce(); expect(f.end).toHaveBeenCalledOnce();
  });
  it('cierra el pool si falla la validación', async () => {
    const f = fakePool(false);
    await expect(runBootstrapAdmin(f.pool, { ...input, confirmation: '' })).rejects.toThrow();
    expect(f.end).toHaveBeenCalledOnce(); expect(f.pool.connect).not.toHaveBeenCalled();
  });
});
