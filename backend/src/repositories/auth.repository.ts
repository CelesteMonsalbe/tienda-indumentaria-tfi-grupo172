import type { Pool, PoolClient } from 'pg';
import type { PublicUser, AuthIdentity } from '../types/auth';
import { withTransaction } from '../config/transaction';

export type UserRecord = PublicUser & { password_hash: string; activo: boolean };
export class AuthRepository {
  constructor(private readonly pool: Pool) {}
  async transaction<T>(operation: (client: PoolClient) => Promise<T>): Promise<T> {
    return withTransaction(this.pool, operation);
  }
  async lockByEmail(client: PoolClient, email: string): Promise<UserRecord | undefined> {
    const result = await client.query<UserRecord>('SELECT id, nombre, email, rol, activo, password_hash FROM usuario WHERE lower(email) = lower($1) FOR UPDATE', [email]);
    return result.rows[0];
  }
  async lockById(client: PoolClient, id: number): Promise<UserRecord | undefined> {
    const result = await client.query<UserRecord>('SELECT id, nombre, email, rol, activo, password_hash FROM usuario WHERE id = $1 FOR UPDATE', [id]);
    return result.rows[0];
  }
  async createSession(client: PoolClient, id: string, userId: number, expires: Date): Promise<void> {
    await client.query('INSERT INTO sesion (id, usuario_id, expira_en) VALUES ($1, $2, $3)', [id, userId, expires]);
  }
  async identity(userId: number, sessionId: string): Promise<AuthIdentity | null> {
    const result = await this.pool.query<PublicUser>('SELECT u.id, u.nombre, u.email, u.rol FROM usuario u JOIN sesion s ON s.usuario_id = u.id WHERE u.id = $1 AND s.id = $2 AND u.activo = TRUE AND s.revocado_en IS NULL AND s.expira_en > now()', [userId, sessionId]);
    return result.rows[0] ? { user: result.rows[0], sessionId } : null;
  }
  async revoke(userId: number, sessionId: string): Promise<void> {
    await this.pool.query('UPDATE sesion SET revocado_en = clock_timestamp() WHERE usuario_id = $1 AND id = $2 AND revocado_en IS NULL', [userId, sessionId]);
  }
  async validSession(client: PoolClient, userId: number, sessionId: string): Promise<boolean> {
    const locked = await client.query('SELECT id FROM sesion WHERE id = $1 AND usuario_id = $2 FOR UPDATE', [sessionId, userId]);
    if (!locked.rowCount) return false;
    const result = await client.query('SELECT id FROM sesion WHERE id = $1 AND usuario_id = $2 AND revocado_en IS NULL AND expira_en > clock_timestamp()', [sessionId, userId]);
    return (result.rowCount ?? 0) > 0;
  }
  async updatePasswordAndRevoke(client: PoolClient, userId: number, hash: string): Promise<void> {
    await client.query('UPDATE usuario SET password_hash = $1 WHERE id = $2', [hash, userId]);
    await client.query('UPDATE sesion SET revocado_en = clock_timestamp() WHERE usuario_id = $1 AND revocado_en IS NULL', [userId]);
  }
}
