import { describe, expect, it, vi } from 'vitest';
import { openGuarded, validateConfig, verifyIdentity } from './integration/guards';

const valid = { INTEGRATION_TESTS: '1', INTEGRATION_DB_HOST: '127.0.0.1', INTEGRATION_DB_PORT: '5432', INTEGRATION_DB_NAME: 'tienda_indumentaria_integration_test', INTEGRATION_DB_APP_USER: 'tienda_integration_app', INTEGRATION_DB_APP_PASSWORD: 'ficticio', INTEGRATION_DB_FIXTURE_USER: 'tienda_integration_fixture', INTEGRATION_DB_FIXTURE_PASSWORD: 'ficticio', INTEGRATION_DB_MARKER: 'a'.repeat(64) };
describe('guardas de integración sin red', () => {
  it.each([{ INTEGRATION_TESTS: '' }, { INTEGRATION_DB_NAME: 'tienda_indumentaria_tfi' }, { INTEGRATION_DB_HOST: 'localhost' }, { INTEGRATION_DB_APP_USER: 'postgres' }, { INTEGRATION_DB_PORT: '' }, { INTEGRATION_DB_MARKER: '' }, { INTEGRATION_DB_FIXTURE_PASSWORD: '' }])('rechaza configuración antes de construir un pool', async (invalid) => {
    const factory = vi.fn();
    await expect(openGuarded({ ...valid, ...invalid }, 'app', 'prueba', factory)).rejects.toThrow();
    expect(factory).not.toHaveBeenCalled();
  });
  it('valida identidad tras conectarse y rechaza una marca distinta', async () => {
    const config = validateConfig(valid);
    const query = vi.fn().mockResolvedValue({ rows: [{ db: config.database, username: config.appUser, schema: 'public', marker: 'b'.repeat(64) }] });
    await expect(verifyIdentity({ query } as never, config, 'app')).rejects.toThrow();
  });
  it('cierra la conexión y el pool si falla la identidad sin intentar modificar datos', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ db: 'otra', username: 'tienda_integration_app', schema: 'public', marker: valid.INTEGRATION_DB_MARKER }] });
    const release = vi.fn(); const end = vi.fn().mockResolvedValue(undefined);
    const factory = vi.fn().mockReturnValue({ connect: vi.fn().mockResolvedValue({ query, release }), end });
    await expect(openGuarded(valid, 'app', 'test', factory)).rejects.toThrow();
    expect(query).toHaveBeenCalledOnce();
    expect(query.mock.calls[0][0]).toMatch(/^SELECT /);
    expect(release).toHaveBeenCalledOnce(); expect(end).toHaveBeenCalledOnce();
  });
});
