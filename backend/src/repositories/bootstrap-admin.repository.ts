import type { Pool } from 'pg';
import { withTransaction } from '../config/transaction';
import { ADMIN_LOCK_KEY } from './admin-transaction.repository';
import { UsersRepository, type NewUserRecord } from './users.repository';

export class BootstrapAdminRepository {
  constructor(private readonly pool: Pool) {}

  async createIfEmpty(user: NewUserRecord): Promise<boolean> {
    return withTransaction(this.pool, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1, $2)', [...ADMIN_LOCK_KEY]);
      const result = await client.query<{ occupied: boolean }>('SELECT EXISTS (SELECT id FROM usuario) AS occupied');
      if (result.rows[0]?.occupied !== false) return false;
      await new UsersRepository(this.pool).insert(client, user);
      return true;
    }, 'read committed');
  }
}
