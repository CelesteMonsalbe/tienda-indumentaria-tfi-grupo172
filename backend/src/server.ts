import 'dotenv/config';
import { createApp } from './app';
import { loadEnv } from './config/env';
import { createPool } from './config/database';
import { HealthRepository } from './repositories/health.repository';
import { HealthService } from './services/health.service';
import { AuthRepository } from './repositories/auth.repository';
import { AuthService } from './services/auth.service';
import { Tokens } from './utils/token';
import { UsersRepository } from './repositories/users.repository';
import { AdminTransactionRepository } from './repositories/admin-transaction.repository';
import { UsersService } from './services/users.service';

const env = loadEnv();
const pool = createPool(env.db);
pool.on('error', () => { console.error('Error inesperado en el pool de PostgreSQL'); });
const auth = new AuthService(new AuthRepository(pool), new Tokens(env.jwt), env.jwt.expiresInMinutes);
const users = new UsersService(new UsersRepository(pool), new AdminTransactionRepository(pool));
const app = createApp(new HealthService(new HealthRepository(pool)), env.corsOrigins, auth, env.nodeEnv === 'production', users, env.nodeEnv === 'development');
const server = app.listen(env.port, () => { console.log(`API escuchando en el puerto ${env.port}`); });

function shutdown() {
  server.close(() => {
    void pool.end().then(() => process.exit(0)).catch(() => process.exit(1));
  });
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
