// Se ejecuta UNA vez antes de todos los tests: recrea la base de TEST desde schema.sql.
// Nunca toca la base de desarrollo (tienda_indumentaria): solo tienda_indumentaria_test.
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const TEST_DB = 'tienda_indumentaria_test';
const conn = (database) => ({
  database,
  host: process.env.PGHOST || 'localhost',
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER || 'postgres', // la contraseña se toma de PGPASSWORD
});

module.exports = async () => {
  const admin = new Client(conn('postgres'));
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${TEST_DB}`);
  await admin.end();

  const db = new Client(conn(TEST_DB));
  await db.connect();
  const schema = fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8');
  await db.query(schema);
  await db.end();
};
