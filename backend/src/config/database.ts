import { Pool } from 'pg';
import type { loadEnv } from './env';

export function createPool(config: ReturnType<typeof loadEnv>['db']): Pool {
  return new Pool({ ...config, connectionTimeoutMillis: 5000 });
}
