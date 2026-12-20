import { Client } from 'pg';
import { connect, resetDb, PG } from './helpers';

let db: Client;
beforeAll(async () => { db = await connect(); });
afterAll(async () => { await db.end(); });
beforeEach(async () => { await resetDb(db); });

// Seed: producto 1 (variantes S Negro, M Negro, M Blanco), producto 2 (38 Negro, 40 Negro).

describe('variante: unicidad (NULL cuenta en la comparación)', () => {
  test('rechaza la misma variante duplicada', async () => {
    await expect(
      db.query(`INSERT INTO variante (producto_id, talle, color) VALUES (1, 'S', 'Negro')`),
    ).rejects.toMatchObject({ code: PG.UNIQUE });
  });

  test('rechaza dos variantes con el mismo color y sin talle', async () => {
    await db.query(`INSERT INTO variante (producto_id, talle, color) VALUES (1, NULL, 'Rojo')`);
    await expect(
      db.query(`INSERT INTO variante (producto_id, talle, color) VALUES (1, NULL, 'Rojo')`),
    ).rejects.toMatchObject({ code: PG.UNIQUE });
  });

  test('rechaza dos variantes sin talle ni color del mismo producto', async () => {
    await db.query(`INSERT INTO variante (producto_id) VALUES (1)`);
    await expect(db.query(`INSERT INTO variante (producto_id) VALUES (1)`)).rejects.toMatchObject({
      code: PG.UNIQUE,
    });
  });

  test('acepta la misma combinación en productos distintos', async () => {
    const r = await db.query(
      `INSERT INTO variante (producto_id, talle, color) VALUES (2, 'M', 'Negro')`,
    );
    expect(r.rowCount).toBe(1);
  });

  test('rechaza talle o color vacíos (la ausencia es NULL)', async () => {
    await expect(
      db.query(`INSERT INTO variante (producto_id, talle) VALUES (1, '')`),
    ).rejects.toMatchObject({ code: PG.CHECK });
    await expect(
      db.query(`INSERT INTO variante (producto_id, color) VALUES (1, '')`),
    ).rejects.toMatchObject({ code: PG.CHECK });
  });
});

describe('bajas lógicas', () => {
  test('no se puede borrar un producto que tiene variantes', async () => {
    await expect(db.query(`DELETE FROM producto WHERE id = 1`)).rejects.toMatchObject({
      code: PG.FOREIGN_KEY,
    });
  });

  test('se puede desactivar un producto', async () => {
    const r = await db.query(`UPDATE producto SET activo = FALSE WHERE id = 1`);
    expect(r.rowCount).toBe(1);
  });
});

describe('stock', () => {
  test('ningún contador puede quedar negativo', async () => {
    for (const col of ['cantidad_disponible', 'cantidad_reservada', 'cantidad_fallada']) {
      await expect(
        db.query(`UPDATE variante SET ${col} = -1 WHERE id = 1`),
      ).rejects.toMatchObject({ code: PG.CHECK });
    }
  });
});

describe('venta_item.origen', () => {
  test('acepta disponible y fallado', async () => {
    for (const origen of ['disponible', 'fallado']) {
      const r = await db.query(
        `INSERT INTO venta_item (venta_id, variante_id, cantidad, precio_unitario_aplicado, costo_unitario_aplicado, origen)
        VALUES (1, 1, 1, 100, 50, $1)`,
        [origen],
      );
      expect(r.rowCount).toBe(1);
    }
  });

  test('rechaza reservado: una venta no sale del stock reservado', async () => {
    await expect(
      db.query(
        `INSERT INTO venta_item (venta_id, variante_id, cantidad, precio_unitario_aplicado, costo_unitario_aplicado, origen)
        VALUES (1, 1, 1, 100, 50, 'reservado')`,
      ),
    ).rejects.toMatchObject({ code: PG.CHECK });
  });
});

describe('pago', () => {
  test('rechaza un monto menor o igual a cero', async () => {
    await expect(
      db.query(`INSERT INTO pago (pedido_id, monto, usuario_id) VALUES (1, 0, 1)`),
    ).rejects.toMatchObject({ code: PG.CHECK });
  });

  test('rechaza un pago a un pedido inexistente', async () => {
    await expect(
      db.query(`INSERT INTO pago (pedido_id, monto, usuario_id) VALUES (999, 100, 1)`),
    ).rejects.toMatchObject({ code: PG.FOREIGN_KEY });
  });

  test('no se puede borrar un pedido que tiene pagos', async () => {
    await expect(db.query(`DELETE FROM pedido WHERE id = 1`)).rejects.toMatchObject({
      code: PG.FOREIGN_KEY,
    });
  });
});

describe('ingreso_item.precio_compra (ingreso pendiente de costo)', () => {
  test('acepta NULL', async () => {
    const r = await db.query(
      `INSERT INTO ingreso_item (ingreso_id, variante_id, cantidad_recibida, precio_compra)
      VALUES (1, 5, 3, NULL)`,
    );
    expect(r.rowCount).toBe(1);
  });

  test('rechaza un costo negativo', async () => {
    await expect(
      db.query(
        `INSERT INTO ingreso_item (ingreso_id, variante_id, cantidad_recibida, precio_compra)
        VALUES (1, 5, 3, -1)`,
      ),
    ).rejects.toMatchObject({ code: PG.CHECK });
  });

    test('el seed incluye un ingreso pendiente de costo', async () => {
    const r = await db.query(`SELECT count(*)::int AS n FROM ingreso_item WHERE precio_compra IS NULL`);
    expect(r.rows[0].n).toBe(1);
  });

  test('el ítem pendiente del seed NO suma stock ni genera movimiento', async () => {
    const v = await db.query(`SELECT cantidad_disponible FROM variante WHERE id = 4`);
    expect(v.rows[0].cantidad_disponible).toBe(0);
    const m = await db.query(`SELECT count(*)::int AS n FROM movimiento_stock WHERE variante_id = 4`);
    expect(m.rows[0].n).toBe(0);
  });
});

describe('venta_item.costo_unitario_aplicado (no se vende sin costo)', () => {
  test('rechaza un ítem de venta sin costo', async () => {
    await expect(
      db.query(
        `INSERT INTO venta_item (venta_id, variante_id, cantidad, precio_unitario_aplicado, costo_unitario_aplicado)
        VALUES (1, 1, 1, 8500, NULL)`,
      ),
    ).rejects.toMatchObject({ code: PG.NOT_NULL });
  });

  test('rechaza un costo negativo', async () => {
    await expect(
      db.query(
        `INSERT INTO venta_item (venta_id, variante_id, cantidad, precio_unitario_aplicado, costo_unitario_aplicado)
        VALUES (1, 1, 1, 8500, -1)`,
      ),
    ).rejects.toMatchObject({ code: PG.CHECK });
  });
});