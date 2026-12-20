import { Client } from 'pg';
import { connect, resetDb } from './helpers';

let db: Client;
beforeAll(async () => { db = await connect(); });
afterAll(async () => { await db.end(); });
beforeEach(async () => { await resetDb(db); });

// Regla de negocio: un pedido se puede cancelar solo si NO está despachado/entregado
// ni totalmente pagado. La seña no se devuelve (los pagos se conservan) y el stock
// reservado vuelve a disponible. Todo en una transacción, y cancelar dos veces no
// libera el stock dos veces. Seed: pedido 1 = 3 x variante 3 reservadas, seña 5000, saldo 20500.

/** Cancela el pedido. Devuelve false si no se puede cancelar (el backend respondería 409). */
async function cancelar(pedidoId: number, usuarioId = 1): Promise<boolean> {
    await db.query('BEGIN');
    try {
        // El UPDATE condicional es la guarda: solo cancela si sigue siendo cancelable y tiene saldo.
        const upd = await db.query(
            `UPDATE pedido SET estado = 'cancelado'
            WHERE id = $1
                AND estado NOT IN ('despachado', 'entregado', 'cancelado')
                AND (SELECT saldo FROM v_pedido_totales WHERE pedido_id = $1) > 0
            RETURNING id`,
            [pedidoId],
        );
        if (upd.rowCount === 0) {
            await db.query('ROLLBACK');
            return false;
        }
        const items = await db.query(
            `SELECT variante_id, cantidad FROM pedido_item WHERE pedido_id = $1 ORDER BY variante_id`,
            [pedidoId],
        );
        for (const it of items.rows) {
            await db.query(
                `UPDATE variante
                SET cantidad_reservada = cantidad_reservada - $2,
                    cantidad_disponible = cantidad_disponible + $2
                WHERE id = $1`,
                [it.variante_id, it.cantidad],
            );
            await db.query(
                `INSERT INTO movimiento_stock (variante_id, tipo, cantidad, usuario_id, referencia_tipo, referencia_id, origen)
                VALUES ($1, 'liberacion', $2, $3, 'pedido', $4, 'reservado')`,
                [it.variante_id, it.cantidad, usuarioId, pedidoId],
            );
        }
        await db.query(
            `INSERT INTO historial_estado_pedido (pedido_id, estado, usuario_id, motivo)
            VALUES ($1, 'cancelado', $2, 'Pedido cancelado')`,
            [pedidoId, usuarioId],
        );
        await db.query('COMMIT');
        return true;
    } catch (e) {
        await db.query('ROLLBACK');
        throw e;
    }
}

async function variante3() {
    const { rows } = await db.query(
        `SELECT cantidad_disponible, cantidad_reservada FROM variante WHERE id = 3`,
    );
    return rows[0];
}

describe('cancelación de pedidos', () => {
    test('el seed parte con 3 unidades reservadas y 0 disponibles de la variante 3', async () => {
        expect(await variante3()).toEqual({ cantidad_disponible: 0, cantidad_reservada: 3 });
    });

    test('cancelar libera el stock reservado y registra la liberación', async () => {
        expect(await cancelar(1)).toBe(true);
        expect(await variante3()).toEqual({ cantidad_disponible: 3, cantidad_reservada: 0 });

        const mov = await db.query(
            `SELECT tipo, cantidad, origen FROM movimiento_stock WHERE variante_id = 3 AND tipo = 'liberacion'`,
        );
        expect(mov.rows).toEqual([{ tipo: 'liberacion', cantidad: 3, origen: 'reservado' }]);
    });

    test('la seña NO se devuelve: los pagos se conservan', async () => {
        await cancelar(1);
        const pagos = await db.query(`SELECT count(*)::int AS n, sum(monto) AS suma FROM pago WHERE pedido_id = 1`);
        expect(pagos.rows[0].n).toBe(1);
        expect(Number(pagos.rows[0].suma)).toBe(5000);
        const t = await db.query(`SELECT total_pagado FROM v_pedido_totales WHERE pedido_id = 1`);
        expect(Number(t.rows[0].total_pagado)).toBe(5000);
    });

    test('queda el pedido en estado cancelado y registrado en el historial', async () => {
        await cancelar(1);
        const p = await db.query(`SELECT estado FROM pedido WHERE id = 1`);
        expect(p.rows[0].estado).toBe('cancelado');
        const h = await db.query(`SELECT estado FROM historial_estado_pedido WHERE pedido_id = 1 ORDER BY id`);
        expect(h.rows.map((r) => r.estado)).toEqual(['pendiente', 'confirmado', 'cancelado']);
    });

    test('se puede cancelar un pedido confirmado con seña (la seña queda retenida)', async () => {
        const p = await db.query(`SELECT estado FROM pedido WHERE id = 1`);
        expect(p.rows[0].estado).toBe('confirmado');
        expect(await cancelar(1)).toBe(true);
        expect(await variante3()).toEqual({ cantidad_disponible: 3, cantidad_reservada: 0 });
    });

    test('cancelar dos veces no libera el stock dos veces', async () => {
        expect(await cancelar(1)).toBe(true);
        expect(await cancelar(1)).toBe(false);
        expect(await variante3()).toEqual({ cantidad_disponible: 3, cantidad_reservada: 0 });
        const mov = await db.query(
            `SELECT count(*)::int AS n FROM movimiento_stock WHERE tipo = 'liberacion' AND variante_id = 3`,
        );
        expect(mov.rows[0].n).toBe(1);
    });

    test('no se puede cancelar un pedido despachado', async () => {
        await db.query(`UPDATE pedido SET estado = 'despachado' WHERE id = 1`);
        expect(await cancelar(1)).toBe(false);
        expect(await variante3()).toEqual({ cantidad_disponible: 0, cantidad_reservada: 3 });
    });

    test('no se puede cancelar un pedido totalmente pagado', async () => {
        await db.query(`INSERT INTO pago (pedido_id, monto, usuario_id) VALUES (1, 20500, 1)`); // saldo 0
        expect(await cancelar(1)).toBe(false);
        expect(await variante3()).toEqual({ cantidad_disponible: 0, cantidad_reservada: 3 });
    });

        test('se puede cancelar un pedido con retiro que está listo para retirar (con seña)', async () => {
        await db.query(`UPDATE pedido SET tipo_entrega = 'retiro', estado = 'listo_para_retirar' WHERE id = 1`);
        expect(await cancelar(1)).toBe(true);
        expect(await variante3()).toEqual({ cantidad_disponible: 3, cantidad_reservada: 0 });
    });

    test('no se puede cancelar un pedido entregado', async () => {
        await db.query(`UPDATE pedido SET estado = 'entregado' WHERE id = 1`);
        expect(await cancelar(1)).toBe(false);
        expect(await variante3()).toEqual({ cantidad_disponible: 0, cantidad_reservada: 3 });
    });
});