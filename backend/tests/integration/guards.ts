import { Pool, type PoolClient, type PoolConfig } from 'pg';

export type IntegrationConfig = { host: string; port: number; database: string; appUser: string; appPassword: string; fixtureUser: string; fixturePassword: string; marker: string };
export function validateConfig(env: NodeJS.ProcessEnv): IntegrationConfig {
  if (env.INTEGRATION_TESTS !== '1' || env.INTEGRATION_DB_HOST !== '127.0.0.1' || env.INTEGRATION_DB_NAME !== 'tienda_indumentaria_integration_test' || env.INTEGRATION_DB_APP_USER !== 'tienda_integration_app' || env.INTEGRATION_DB_FIXTURE_USER !== 'tienda_integration_fixture') throw new Error('Configuración de aislamiento inválida');
  const port = env.INTEGRATION_DB_PORT;
  if (!port || !/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) throw new Error('Puerto de integración inválido');
  const appPassword = env.INTEGRATION_DB_APP_PASSWORD;
  const fixturePassword = env.INTEGRATION_DB_FIXTURE_PASSWORD;
  const marker = env.INTEGRATION_DB_MARKER;
  if (!appPassword || !fixturePassword || !marker || !/^[a-f0-9]{64}$/.test(marker)) throw new Error('Credenciales o marca de integración ausentes o inválidas');
  return { host: env.INTEGRATION_DB_HOST, port: Number(port), database: env.INTEGRATION_DB_NAME, appUser: env.INTEGRATION_DB_APP_USER, appPassword, fixtureUser: env.INTEGRATION_DB_FIXTURE_USER, fixturePassword, marker };
}

export async function verifyIdentity(client: Pick<PoolClient, 'query'>, config: IntegrationConfig, role: 'app' | 'fixture'): Promise<void> {
  const result = await client.query<{ db: string; username: string; schema: string; marker: string }>(
    "SELECT current_database() AS db, current_user AS username, current_schema() AS schema, marker FROM public.integration_identity WHERE id = 1",
  );
  const row = result.rows[0];
  if (result.rows.length !== 1 || row.db !== config.database || row.username !== (role === 'app' ? config.appUser : config.fixtureUser) || row.schema !== 'public' || row.marker !== config.marker) throw new Error('Identidad de base de integración inválida');
}

export async function openGuarded(env: NodeJS.ProcessEnv, role: 'app' | 'fixture', applicationName: string, factory: (config: PoolConfig) => Pool = (config) => new Pool(config)) {
  const config = validateConfig(env); // No abrir conexiones antes de esta comprobación.
  const pool = factory({ host: config.host, port: config.port, database: config.database, user: role === 'app' ? config.appUser : config.fixtureUser, password: role === 'app' ? config.appPassword : config.fixturePassword, application_name: applicationName, max: 1, ssl: false, connectionTimeoutMillis: 5000, statement_timeout: 20000, lock_timeout: 12000, idle_in_transaction_session_timeout: 25000, options: '-c search_path=public' });
  let client: PoolClient | undefined;
  try {
    client = await pool.connect();
    await verifyIdentity(client, config, role);
    return { pool, client, config, role, async close() { client!.release(); await pool.end(); } };
  } catch (error) { client?.release(); await pool.end(); throw error; }
}
