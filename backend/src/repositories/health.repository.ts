import type { Pool } from 'pg';

export class HealthRepository {
  constructor(private readonly pool: Pool) {}

  async check(): Promise<void> {
    await this.pool.query('SELECT 1');
  }
}
