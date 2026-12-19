import { describe, expect, it } from 'vitest';
import { hashPassword, validateNewPassword, verifyPassword } from '../src/utils/password';

describe('contraseñas', () => {
  it('acepta límites de 15 y 128 puntos de código y rechaza sus extremos', () => {
    expect(() => validateNewPassword('a'.repeat(15))).not.toThrow();
    expect(() => validateNewPassword('😀'.repeat(128))).not.toThrow();
    expect(() => validateNewPassword('a'.repeat(14))).toThrow();
    expect(() => validateNewPassword('a'.repeat(129))).toThrow();
  });

  it('genera Argon2id con sal única y verifica sin modificar espacios', async () => {
    const password = '  contraseña ficticia de prueba  ';
    const first = await hashPassword(password);
    const second = await hashPassword(password);
    expect(first).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(first).not.toBe(second);
    expect(await verifyPassword(first, password)).toBe(true);
    expect(await verifyPassword(first, password.trim())).toBe(false);
    expect(await verifyPassword(first, 'contraseña distinta ficticia')).toBe(false);
    expect(await verifyPassword('reemplazar_por_hash_real', password)).toBe(false);
  });

  it('no genera hash para contraseñas fuera de la política', async () => {
    await expect(hashPassword('corta')).rejects.toThrow();
  });
});
