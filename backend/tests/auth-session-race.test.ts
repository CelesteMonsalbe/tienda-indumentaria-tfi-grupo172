import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { AuthRepository } from '../src/repositories/auth.repository';
import { AuthService } from '../src/services/auth.service';
import { Tokens } from '../src/utils/token';
import * as passwords from '../src/utils/password';

afterEach(() => vi.restoreAllMocks());
const config = { secret: Buffer.alloc(32, 4).toString('base64url'), issuer: 'unit', audience: 'unit', expiresInMinutes: 30 };

describe('revalidación de sesión y hashes inválidos', () => {
  it('bloquea la sesión antes de comprobar vigencia con reloj real', async () => {
    const query = vi.fn().mockResolvedValueOnce({ rowCount: 1 }).mockResolvedValueOnce({ rowCount: 1 });
    expect(await new AuthRepository({} as Pool).validSession({ query } as unknown as PoolClient, 2, 'id-ficticio')).toBe(true);
    expect(query.mock.calls[0][0]).toContain('FOR UPDATE'); expect(query.mock.calls[1][0]).toContain('clock_timestamp()');
  });
  it('no consulta vigencia cuando no existe la sesión bloqueada', async () => {
    const query = vi.fn().mockResolvedValue({ rowCount: 0 });
    expect(await new AuthRepository({} as Pool).validSession({ query } as unknown as PoolClient, 2, 'id-ficticio')).toBe(false);
    expect(query).toHaveBeenCalledTimes(1);
  });
  it('rechaza un cambio con sesión revocada sin actualizar el hash', async () => {
    const order: string[] = []; const updatePasswordAndRevoke = vi.fn();
    const repo = { transaction: async (fn: (client: object) => Promise<unknown>) => fn({}), lockById: async () => { order.push('usuario'); return { id: 1, activo: true }; }, validSession: async () => { order.push('sesión'); return false; }, updatePasswordAndRevoke } as unknown as AuthRepository;
    const identity = { user: { id: 1, nombre: 'Prueba', email: 'a@example.invalid', rol: 'administrador' as const }, sessionId: 'id-ficticio' };
    await expect(new AuthService(repo, new Tokens(config), 30).changePassword(identity, 'actual ficticia', 'nueva contraseña ficticia')).rejects.toMatchObject({ status: 401 });
    expect(order).toEqual(['usuario', 'sesión']); expect(updatePasswordAndRevoke).not.toHaveBeenCalled();
  });
  it.each(['reemplazar_por_hash_real', '$argon2id$inválido', '$argon2i$v=19$m=19456,t=2,p=1$abcdefghijk$abcdef'])('usa hash ficticio y rechaza formato incompatible', async (hash) => {
    const verify = vi.spyOn(passwords, 'verifyPasswordStrict').mockResolvedValue(true);
    const createSession = vi.fn();
    const repo = { transaction: async (fn: (client: object) => Promise<unknown>) => fn({}), lockByEmail: async () => ({ id: 1, activo: true, password_hash: hash }), createSession } as unknown as AuthRepository;
    await expect(new AuthService(repo, new Tokens(config), 30).login('ficticio@example.invalid', 'contraseña ficticia')).rejects.toMatchObject({ status: 401 });
    expect(verify).toHaveBeenCalledOnce(); expect(verify.mock.calls[0][0]).toMatch(/^\$argon2id\$v=19\$/); expect(createSession).not.toHaveBeenCalled();
  });
  it('propaga errores internos del motor al verificar hashes reconocidos', async () => {
    const hash = await passwords.hashPassword('contraseña ficticia segura');
    vi.spyOn(passwords, 'verifyPasswordStrict').mockRejectedValue(new Error('error interno ficticio'));
    const repo = { transaction: async (fn: (client: object) => Promise<unknown>) => fn({}), lockByEmail: async () => ({ id: 1, activo: true, password_hash: hash }) } as unknown as AuthRepository;
    await expect(new AuthService(repo, new Tokens(config), 30).login('ficticio@example.invalid', 'contraseña ficticia')).rejects.toThrow('error interno ficticio');
  });
});
