import type { Pool } from 'pg';
import { BootstrapAdminRepository } from '../repositories/bootstrap-admin.repository';
import { initializeFirstAdmin, type BootstrapInput } from '../services/bootstrap-admin.service';

export async function runBootstrapAdmin(pool: Pool, input: BootstrapInput): Promise<boolean> {
  try {
    return await initializeFirstAdmin(new BootstrapAdminRepository(pool), input);
  } finally {
    await pool.end();
  }
}
