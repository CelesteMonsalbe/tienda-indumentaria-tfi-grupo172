import 'dotenv/config';
import { createApp } from './app';
import { loadEnv } from './config/env';
import { createPool } from './config/database';
import { HealthRepository } from './repositories/health.repository';
import { HealthService } from './services/health.service';

const env = loadEnv();
const pool = createPool(env.db);
pool.on('error', () => { console.error('Error inesperado en el pool de PostgreSQL'); });
const app = createApp(new HealthService(new HealthRepository(pool)), env.corsOrigins);
const server = app.listen(env.port, () => { console.log(`API escuchando en el puerto ${env.port}`); });

function shutdown() {
  server.close(() => {
    void pool.end().then(() => process.exit(0)).catch(() => process.exit(1));
  });
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
