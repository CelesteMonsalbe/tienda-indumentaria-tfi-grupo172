import type { Pool } from 'pg';
import type { SeedUserRepository } from '../services/seed-user-init.service';

export class PgSeedUserRepository implements SeedUserRepository {
  constructor(private readonly pool: Pool) {}

  async replacePlaceholder(email: string, hash: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE usuario SET password_hash = $1
       WHERE lower(email) = $2 AND password_hash = $3`,
      [hash, email, 'reemplazar_por_hash_real'],
    );
    return result.rowCount === 1;
  }
}
