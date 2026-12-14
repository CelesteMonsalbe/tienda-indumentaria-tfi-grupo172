import fs from 'fs';
import path from 'path';
import { Client } from 'pg';

export const TEST_DB = 'tienda_indumentaria_test';

export async function connect(): Promise<Client> {
  const client = new Client({
    database: TEST_DB,
    host: process.env.PGHOST || 'localhost',
    port: Number(process.env.PGPORT || 5432),
    user: process.env.PGUSER || 'postgres', // la contraseña se toma de PGPASSWORD
  });
  await client.connect();
  return client;
}

/** Vacía todas las tablas, reinicia los ids y vuelve a cargar seed.sql. */
export async function resetDb(client: Client): Promise<void> {
  const { rows } = await client.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
  );
  const tables = rows.map((r) => `"${r.tablename}"`).join(', ');
  await client.query(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`);
  const seed = fs.readFileSync(path.join(__dirname, '..', '..', 'seed.sql'), 'utf8');
  await client.query(seed);
}

/** Códigos de error de PostgreSQL usados en los tests. */
export const PG = {
  NOT_NULL: '23502',
  UNIQUE: '23505',
  FOREIGN_KEY: '23503',
  CHECK: '23514',
};
