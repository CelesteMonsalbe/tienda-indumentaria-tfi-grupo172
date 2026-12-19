import type { Pool, PoolClient } from 'pg';

// El valor por defecto preserva el BEGIN usado por autenticación.
export async function withTransaction<T>(
  pool: Pool,
  operation: (client: PoolClient) => Promise<T>,
  isolation?: 'read committed',
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query(isolation === 'read committed' ? 'BEGIN ISOLATION LEVEL READ COMMITTED' : 'BEGIN');
    const value = await operation(client);
    await client.query('COMMIT');
    return value;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* conservar el error original */ }
    throw error;
  } finally {
    client.release();
  }
}
