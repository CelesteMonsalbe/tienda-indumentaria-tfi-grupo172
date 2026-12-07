import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../src/config/env';

const validEnv = {
  NODE_ENV: 'test', PORT: '3000', CORS_ORIGINS: 'http://localhost:5173',
  DB_HOST: 'localhost', DB_PORT: '5432', DB_NAME: 'test_db',
  DB_USER: 'test_user', DB_PASSWORD: '  contraseña ficticia  ',
};

beforeEach(() => {
  for (const [key, value] of Object.entries(validEnv)) vi.stubEnv(key, value);
});
afterEach(() => vi.unstubAllEnvs());

describe('validación de configuración', () => {
  it.each(['CORS_ORIGINS', 'DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'])('rechaza %s ausente', (name) => {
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
});
