import 'dotenv/config';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { loadEnv } from '../config/env';
import { createPool } from '../config/database';
import { PgSeedUserRepository } from '../repositories/seed-user-init.repository';
import { initializeSeedUser } from '../services/seed-user-init.service';
import { readPassword } from './read-password';

async function main(): Promise<void> {
  if (!stdin.isTTY || !stdout.isTTY) throw new Error('Se requiere una terminal interactiva');
  const config = loadEnv();
  const rl = createInterface({ input: stdin, output: stdout });
  let email: string;
  try { email = await rl.question('Correo del usuario del seed: '); } finally { rl.close(); }
  const password = await readPassword('Contraseña: ');
  const confirmation = await readPassword('Confirmar contraseña: ');
  const pool = createPool(config.db);
  pool.on('error', () => { console.error('Error inesperado en el pool de PostgreSQL'); });
  try {
    const updated = await initializeSeedUser(new PgSeedUserRepository(pool), email, password, confirmation);
    console.log(updated ? 'Usuario inicializado correctamente.' : 'No se actualizó ningún usuario: no existe o ya fue inicializado.');
    if (!updated) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

void main().catch(() => {
  console.error('No se pudo completar la inicialización. Verificá la entrada y la configuración.');
  process.exitCode = 1;
});
