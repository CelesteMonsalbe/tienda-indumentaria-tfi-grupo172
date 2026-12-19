import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import { initializeSeedUser } from '../src/services/seed-user-init.service';
import { PgSeedUserRepository } from '../src/repositories/seed-user-init.repository';
import { verifyPassword } from '../src/utils/password';

describe('inicialización de usuario del seed', () => {
  const password = ' contraseña ficticia segura ';

  it('normaliza el correo permitido y pasa un hash verificable al repositorio', async () => {
    const replacePlaceholder = vi.fn().mockResolvedValue(true);
    expect(await initializeSeedUser({ replacePlaceholder }, ' ADMIN@TIENDA.COM ', password, password)).toBe(true);
    const [email, hash] = replacePlaceholder.mock.calls[0];
    expect(email).toBe('admin@tienda.com');
    expect(hash).not.toBe(password);
    expect(await verifyPassword(hash, password)).toBe(true);
  });

  it('rechaza correos ajenos, contraseñas distintas o inválidas sin actualizar', async () => {
    const replacePlaceholder = vi.fn();
    const repo = { replacePlaceholder };
    await expect(initializeSeedUser(repo, 'otro@tienda.com', password, password)).rejects.toThrow();
    await expect(initializeSeedUser(repo, 'admin@tienda.com', password, 'otra')).rejects.toThrow();
    await expect(initializeSeedUser(repo, 'admin@tienda.com', 'corta', 'corta')).rejects.toThrow();
    expect(replacePlaceholder).not.toHaveBeenCalled();
  });

  it('informa si el usuario no existe o ya no contiene el marcador', async () => {
    const replacePlaceholder = vi.fn().mockResolvedValue(false);
    expect(await initializeSeedUser({ replacePlaceholder }, 'vendedora1@tienda.com', password, password)).toBe(false);
  });

  it('usa una actualización condicional y parametrizada', async () => {
    const query = vi.fn().mockResolvedValueOnce({ rowCount: 1 }).mockResolvedValueOnce({ rowCount: 0 });
    const repo = new PgSeedUserRepository({ query } as unknown as Pool);
    expect(await repo.replacePlaceholder('admin@tienda.com', 'hash-ficticio')).toBe(true);
    expect(await repo.replacePlaceholder('admin@tienda.com', 'hash-ficticio')).toBe(false);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toMatch(/SET password_hash = \$1/);
    expect(sql).toMatch(/lower\(email\) = \$2 AND password_hash = \$3/);
    expect(params).toEqual(['hash-ficticio', 'admin@tienda.com', 'reemplazar_por_hash_real']);
  });
});
