import { Client } from 'pg';
import { connect, resetDb, PG } from './helpers';

/**
 * Estos tests validan las garantías de la BASE y el PATRÓN de descuento atómico
 * que se le pide al backend (ver indicaciones de backend, sección 1).
 * Los tests de la API (venta, reserva, liberación) se escriben cuando existan los endpoints.
 */

let a: Client; // conexión de una "vendedora"
let b: Client; // conexión de otra "vendedora"
beforeAll(async () => { a = await connect(); b = await connect(); });
afterAll(async () => { await a.end(); await b.end(); });
beforeEach(async () => { await resetDb(a); });

// Descuento atómico: la condición va dentro del UPDATE.
const DESCONTAR = `UPDATE variante SET cantidad_disponible = cantidad_disponible - $1
                   WHERE id = $2 AND cantidad_disponible >= $1`;

const disponible = async (c: Client, id: number) =>
  (await c.query(`SELECT cantidad_disponible AS n FROM variante WHERE id = $1`, [id])).rows[0].n;

describe('concurrencia sobre la última unidad', () => {
  test('dos operaciones simultáneas: solo una se queda con la unidad', async () => {
    await a.query(`UPDATE variante SET cantidad_disponible = 1 WHERE id = 5`);

    await a.query('BEGIN');
    await b.query('BEGIN');
    const ra = await a.query(DESCONTAR, [1, 5]); // A toma la fila
    const pendienteB = b.query(DESCONTAR, [1, 5]); // B queda esperando a que A termine
    await a.query('COMMIT');
    const rb = await pendienteB; // B reevalúa la condición con el stock ya descontado
    await b.query('ROLLBACK');

    expect(ra.rowCount).toBe(1);
    expect(rb.rowCount).toBe(0); // sin stock: el backend debe responder error, no vender
    expect(await disponible(a, 5)).toBe(0);
  });

  test('con stock suficiente para las dos, ambas operaciones se completan', async () => {
    await a.query(`UPDATE variante SET cantidad_disponible = 2 WHERE id = 5`);

    await a.query('BEGIN');
    await b.query('BEGIN');
    const ra = await a.query(DESCONTAR, [1, 5]);
    const pendienteB = b.query(DESCONTAR, [1, 5]);
    await a.query('COMMIT');
    const rb = await pendienteB;
    await b.query('COMMIT');

    expect([ra.rowCount, rb.rowCount]).toEqual([1, 1]);
    expect(await disponible(a, 5)).toBe(0);
  });
});

describe('todo o nada con varias variantes', () => {
  test('si una variante no tiene stock, se revierte también la anterior', async () => {
    // variante 5 tiene 6 unidades; variante 1 tiene 4 (seed: 5 menos la venta del ejemplo)
    const antes5 = await disponible(a, 5);
    const antes1 = await disponible(a, 1);

    await a.query('BEGIN');
    const ok = await a.query(DESCONTAR, [2, 5]); // alcanza
    const falla = await a.query(DESCONTAR, [antes1 + 1, 1]); // no alcanza
    expect(ok.rowCount).toBe(1);
    expect(falla.rowCount).toBe(0);
    await a.query('ROLLBACK'); // el backend revierte toda la operación

    expect(await disponible(a, 5)).toBe(antes5); // quedó como estaba
    expect(await disponible(a, 1)).toBe(antes1);
  });
});

describe('red de seguridad: el CHECK impide el stock negativo', () => {
  test('leer y después escribir sin condición termina en error, no en stock negativo', async () => {
    await a.query('BEGIN');
    await expect(
      a.query(`UPDATE variante SET cantidad_disponible = cantidad_disponible - 99 WHERE id = 5`),
    ).rejects.toMatchObject({ code: PG.CHECK });
    await a.query('ROLLBACK');
    expect(await disponible(a, 5)).toBe(6);
  });
});
