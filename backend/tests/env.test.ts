import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../src/config/env';

const validEnv = {
  NODE_ENV: 'test', PORT: '3000', CORS_ORIGINS: 'http://localhost:5173',
  DB_HOST: 'localhost', DB_PORT: '5432', DB_NAME: 'test_db',
  DB_USER: 'test_user', DB_PASSWORD: '  contraseña ficticia  ',
  JWT_SECRET: Buffer.from('clave ficticia para pruebas 1234567890').toString('base64url'),
  JWT_EXPIRES_IN_MINUTES: '30', JWT_ISSUER: 'test-api', JWT_AUDIENCE: 'test-web',
};

beforeEach(() => {
  for (const [key, value] of Object.entries(validEnv)) vi.stubEnv(key, value);
});
afterEach(() => vi.unstubAllEnvs());

describe('validación de configuración', () => {
  it.each(['CORS_ORIGINS', 'DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'JWT_SECRET', 'JWT_ISSUER', 'JWT_AUDIENCE'])('rechaza %s ausente', (name) => {
    vi.stubEnv(name, undefined);
    expect(() => loadEnv()).toThrow(name);
  });

  it('rechaza una contraseña vacía', () => {
    vi.stubEnv('DB_PASSWORD', '');
    expect(() => loadEnv()).toThrow('DB_PASSWORD');
  });

  it.each(['PORT', 'DB_PORT'])('rechaza puertos inválidos en %s', (name) => {
    for (const value of ['0', '65536', '-1', 'abc', '1.5', '']) {
      vi.stubEnv(name, value);
      expect(() => loadEnv()).toThrow(name);
    }
  });

  it.each(['*', 'https://ejemplo.com/ruta', 'ftp://ejemplo.com', 'http://localhost:5173/', 'http://localhost:5173,'])('rechaza el origen inválido %s', (value) => {
    vi.stubEnv('CORS_ORIGINS', value);
    expect(() => loadEnv()).toThrow('CORS_ORIGINS');
  });

  it('conserva la contraseña ficticia exactamente, incluidos los espacios', () => {
    expect(loadEnv().db.password).toBe(validEnv.DB_PASSWORD);
  });

  it.each(['', 'corto', 'a'.repeat(43) + '=', ' '.repeat(44), Buffer.alloc(31).toString('base64url')])('rechaza secretos JWT inválidos', (value) => {
    vi.stubEnv('JWT_SECRET', value);
    expect(() => loadEnv()).toThrow('JWT_SECRET');
  });

  it('conserva el secreto ficticio y usa 30 minutos por defecto', () => {
    vi.stubEnv('JWT_EXPIRES_IN_MINUTES', undefined);
    expect(loadEnv().jwt).toEqual({ secret: validEnv.JWT_SECRET, expiresInMinutes: 30, issuer: 'test-api', audience: 'test-web' });
  });

  it.each(['0', '-1', '1.5', '01', '', '61', '9007199254740992'])('rechaza duración JWT inválida', (value) => {
    vi.stubEnv('JWT_EXPIRES_IN_MINUTES', value);
    expect(() => loadEnv()).toThrow('JWT_EXPIRES_IN_MINUTES');
  });

  it.each(['1', '60'])('acepta el límite de %s minutos', (value) => {
    vi.stubEnv('JWT_EXPIRES_IN_MINUTES', value);
    expect(loadEnv().jwt.expiresInMinutes).toBe(Number(value));
  });

  it.each(['JWT_ISSUER', 'JWT_AUDIENCE'])('rechaza identificadores inválidos para %s', (name) => {
    for (const value of ['', ' ', 'con espacio', 'a'.repeat(256)]) {
      vi.stubEnv(name, value);
      expect(() => loadEnv()).toThrow(name);
    }
  });
});
