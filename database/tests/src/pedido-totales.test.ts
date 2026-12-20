import { Client } from 'pg';
import { connect, resetDb } from './helpers';

let db: Client;
beforeAll(async () => { db = await connect(); });
afterAll(async () => { await db.end(); });
beforeEach(async () => { await resetDb(db); });

// Los NUMERIC llegan como texto desde pg: se convierten a número solo para comparar.
async function totales(pedidoId: number) {
  const { rows } = await db.query(`SELECT * FROM v_pedido_totales WHERE pedido_id = $1`, [pedidoId]);
  return {
    total: Number(rows[0].total),
    pagado: Number(rows[0].total_pagado),
    saldo: Number(rows[0].saldo),
  };
}

describe('v_pedido_totales: total = ítems − descuento; saldo = total − pagado', () => {
  test('el pedido del seed cierra: 3 x 8500 = 25500, seña 5000, saldo 20500', async () => {
    expect(await totales(1)).toEqual({ total: 25500, pagado: 5000, saldo: 20500 });
  });

  test('un segundo pago parcial reduce el saldo', async () => {
    await db.query(`INSERT INTO pago (pedido_id, monto, usuario_id) VALUES (1, 10000, 1)`);
    expect(await totales(1)).toEqual({ total: 25500, pagado: 15000, saldo: 10500 });
  });

  test('el descuento reduce el total y el saldo', async () => {
    await db.query(`UPDATE pedido SET descuento = 1000 WHERE id = 1`);
    expect(await totales(1)).toEqual({ total: 24500, pagado: 5000, saldo: 19500 });
  });

  test('pagar el total completo deja el saldo en cero', async () => {
    await db.query(`INSERT INTO pago (pedido_id, monto, usuario_id) VALUES (1, 20500, 1)`);
    expect((await totales(1)).saldo).toBe(0);
  });

  test('un pedido sin pagos debe todo el total', async () => {
    const { rows } = await db.query(
      `INSERT INTO pedido (cliente_id, tipo_entrega, direccion_envio) VALUES (1, 'envio', 'Otra dirección') RETURNING id`,
    );
    const id = rows[0].id;
    await db.query(
      `INSERT INTO pedido_item (pedido_id, variante_id, cantidad, precio_unitario_aplicado)
        VALUES ($1, 5, 2, 15000)`,
      [id],
    );
    expect(await totales(id)).toEqual({ total: 30000, pagado: 0, saldo: 30000 });
  });

  test('el precio guardado en el ítem no cambia si cambia el catálogo', async () => {
    await db.query(`UPDATE producto SET precio_venta = 99999 WHERE id = 1`);
    expect(await totales(1)).toEqual({ total: 25500, pagado: 5000, saldo: 20500 });
  });
});

describe('pedido ya no guarda saldos sueltos', () => {
  test('no existen las columnas monto_sena ni saldo_pendiente', async () => {
    const { rows } = await db.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'pedido' AND column_name IN ('monto_sena', 'saldo_pendiente')`,
    );
    expect(rows).toHaveLength(0);
  });
});
