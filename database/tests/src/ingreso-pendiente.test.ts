import { Client } from 'pg';
import { connect, resetDb } from './helpers';

let db: Client;
beforeAll(async () => { db = await connect(); });
afterAll(async () => { await db.end(); });
beforeEach(async () => { await resetDb(db); });

// Regla de negocio: la mercadería sin costo cargado no es apta para la venta, así que un ítem
// de ingreso con precio_compra NULL NO suma stock. Al completar el precio, en UNA transacción:
// guardar precio + sumar stock (disponible y fallado) + registrar el movimiento 'ingreso'.
// Estas consultas son las que debe ejecutar el backend; acá se prueba que la base las soporta.

const ITEM_PENDIENTE = 3; // seed: ingreso_item 3 (ingreso 2, variante 4, 4 recibidas, sin precio)

/** Completa el precio de un ítem pendiente. Devuelve false si ya tenía precio. */
async function completarPrecio(precio: number, usuarioId = 1, falloAlFinal = false): Promise<boolean> {
    await db.query('BEGIN');
    try {
        // Condicional: solo actúa si el ítem sigue pendiente (evita sumar el stock dos veces).
        const upd = await db.query(
            `UPDATE ingreso_item SET precio_compra = $2
            WHERE id = $1 AND precio_compra IS NULL
            RETURNING variante_id, cantidad_recibida, cantidad_fallada, ingreso_id`,
            [ITEM_PENDIENTE, precio],
        );
        if (upd.rowCount === 0) {
            await db.query('ROLLBACK');
            return false;
        }
        const { variante_id, cantidad_recibida, cantidad_fallada, ingreso_id } = upd.rows[0];
        await db.query(
            `UPDATE variante
            SET cantidad_disponible = cantidad_disponible + $2,
                cantidad_fallada    = cantidad_fallada + $3
            WHERE id = $1`,
            [variante_id, cantidad_recibida - cantidad_fallada, cantidad_fallada],
        );
        await db.query(
            `INSERT INTO movimiento_stock (variante_id, tipo, cantidad, usuario_id, referencia_tipo, referencia_id)
            VALUES ($1, 'ingreso', $2, $3, 'ingreso', $4)`,
            [variante_id, cantidad_recibida, usuarioId, ingreso_id],
        );
        if (falloAlFinal) throw new Error('falla simulada');
        await db.query('COMMIT');
        return true;
    } catch (e) {
        await db.query('ROLLBACK');
        throw e;
    }
}

async function variante4() {
    const { rows } = await db.query(
        `SELECT cantidad_disponible, cantidad_fallada FROM variante WHERE id = 4`,
    );
    return rows[0];
}

describe('ingreso pendiente de costo: el stock se suma recién al completar el precio', () => {
    test('antes de completar el precio la variante no tiene stock vendible', async () => {
        expect(await variante4()).toEqual({ cantidad_disponible: 0, cantidad_fallada: 0 });
    });

    test('al completar el precio se suma el stock y se registra el movimiento', async () => {
        expect(await completarPrecio(5000)).toBe(true);
        expect(await variante4()).toEqual({ cantidad_disponible: 4, cantidad_fallada: 0 });

        const item = await db.query(`SELECT precio_compra FROM ingreso_item WHERE id = $1`, [ITEM_PENDIENTE]);
        expect(Number(item.rows[0].precio_compra)).toBe(5000);

        const mov = await db.query(
            `SELECT tipo, cantidad, origen FROM movimiento_stock WHERE variante_id = 4`,
        );
        expect(mov.rows).toEqual([{ tipo: 'ingreso', cantidad: 4, origen: 'disponible' }]);
    });

    test('las unidades falladas se reparten entre disponible y fallado', async () => {
        await db.query(`UPDATE ingreso_item SET cantidad_fallada = 1 WHERE id = $1`, [ITEM_PENDIENTE]);
        await completarPrecio(5000);
        expect(await variante4()).toEqual({ cantidad_disponible: 3, cantidad_fallada: 1 });
    });

    test('completar el precio dos veces no suma el stock dos veces', async () => {
        expect(await completarPrecio(5000)).toBe(true);
        expect(await completarPrecio(5000)).toBe(false);
        expect(await variante4()).toEqual({ cantidad_disponible: 4, cantidad_fallada: 0 });
        const mov = await db.query(`SELECT count(*)::int AS n FROM movimiento_stock WHERE variante_id = 4`);
        expect(mov.rows[0].n).toBe(1);
    });

    test('si algo falla en medio, no queda ni precio ni stock ni movimiento', async () => {
        await expect(completarPrecio(5000, 1, true)).rejects.toThrow('falla simulada');
        expect(await variante4()).toEqual({ cantidad_disponible: 0, cantidad_fallada: 0 });
        const item = await db.query(`SELECT precio_compra FROM ingreso_item WHERE id = $1`, [ITEM_PENDIENTE]);
        expect(item.rows[0].precio_compra).toBeNull();
        const mov = await db.query(`SELECT count(*)::int AS n FROM movimiento_stock WHERE variante_id = 4`);
        expect(mov.rows[0].n).toBe(0);
    });
});