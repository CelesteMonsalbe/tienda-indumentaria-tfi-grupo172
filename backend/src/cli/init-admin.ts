import 'dotenv/config';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { loadEnv } from '../config/env';
import { createPool } from '../config/database';
import { BootstrapValidationError } from '../services/bootstrap-admin.service';
import { readPassword } from './read-password';
import { runBootstrapAdmin } from './bootstrap-admin-runner';

async function main(): Promise<void> {
  if (process.argv.length !== 2 || !stdin.isTTY || !stdout.isTTY) throw new Error('Se requiere una terminal interactiva sin argumentos');
  const config = loadEnv();
  const rl = createInterface({ input: stdin, output: stdout });
  let nombre: string; let email: string;
  try {
    nombre = await rl.question('Nombre del administrador: ');
    email = await rl.question('Correo del administrador: ');
  } finally { rl.close(); }
  const password = await readPassword('Contraseña: ');
  const confirmation = await readPassword('Confirmar contraseña: ');
  const pool = createPool(config.db);
  pool.on('error', () => { console.error('Error inesperado en el pool de PostgreSQL.'); });
  const created = await runBootstrapAdmin(pool, { nombre, email, password, confirmation });
  if (created) console.log('Administrador inicial creado correctamente.');
  else { console.error('Inicialización rechazada: ya existe al menos un usuario.'); process.exitCode = 1; }
}

void main().catch((error: unknown) => {
  console.error(error instanceof BootstrapValidationError ? error.message : 'No se pudo completar la inicialización. Verificá la configuración y la entrada.');
  process.exitCode = 1;
});
