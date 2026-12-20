import { Client } from 'pg';
import { connect, resetDb, PG } from './helpers';

let db: Client;
beforeAll(async () => { db = await connect(); });
afterAll(async () => { await db.end(); });
beforeEach(async () => { await resetDb(db); });

// Regla: cualquier cliente puede pedir con envío o con retiro en el local.
// - Envío: necesita dirección. Estados: pendiente → confirmado → despachado → entregado.
// - Retiro: no necesita dirección. Estados: pendiente → confirmado → listo_para_retirar → entregado.
// La base impide 'despachado' en un retiro y 'listo_para_retirar' en un envío.

async function crearPedido(tipo: string, direccion: string | null) {
    const { rows } = await db.query(
        `INSERT INTO pedido (cliente_id, tipo_entrega, direccion_envio) VALUES (1, $1, $2) RETURNING id`,
        [tipo, direccion],
    );
    return rows[0].id as number;
}

describe('pedido.tipo_entrega', () => {
    test('el pedido del seed es con envío', async () => {
        const r = await db.query(`SELECT tipo_entrega FROM pedido WHERE id = 1`);
        expect(r.rows[0].tipo_entrega).toBe('envio');
    });

    test('es obligatorio indicar el tipo de entrega', async () => {
        await expect(
            db.query(`INSERT INTO pedido (cliente_id, direccion_envio) VALUES (1, 'Calle 1')`),
        ).rejects.toMatchObject({ code: PG.NOT_NULL });
    });

    test('un pedido con envío sin dirección se rechaza', async () => {
        await expect(crearPedido('envio', null)).rejects.toMatchObject({ code: PG.CHECK });
        await expect(crearPedido('envio', '   ')).rejects.toMatchObject({ code: PG.CHECK });
    });

    test('un pedido con retiro no necesita dirección', async () => {
        const id = await crearPedido('retiro', null);
        expect(id).toBeGreaterThan(0);
    });
});

describe('estados según el tipo de entrega', () => {
    test('un retiro puede pasar a listo_para_retirar y luego a entregado', async () => {
        const id = await crearPedido('retiro', null);
        await db.query(`UPDATE pedido SET estado = 'listo_para_retirar' WHERE id = $1`, [id]);
        await db.query(`UPDATE pedido SET estado = 'entregado' WHERE id = $1`, [id]);
        const r = await db.query(`SELECT estado FROM pedido WHERE id = $1`, [id]);
        expect(r.rows[0].estado).toBe('entregado');
    });

    test('un retiro no puede quedar despachado', async () => {
        const id = await crearPedido('retiro', null);
        await expect(
            db.query(`UPDATE pedido SET estado = 'despachado' WHERE id = $1`, [id]),
        ).rejects.toMatchObject({ code: PG.CHECK });
    });

    test('un envío no puede quedar listo_para_retirar', async () => {
        await expect(
            db.query(`UPDATE pedido SET estado = 'listo_para_retirar' WHERE id = 1`),
        ).rejects.toMatchObject({ code: PG.CHECK });
    });

    test('un envío despachado no puede cambiarse a retiro', async () => {
        await db.query(`UPDATE pedido SET estado = 'despachado' WHERE id = 1`);
        await expect(
            db.query(`UPDATE pedido SET tipo_entrega = 'retiro' WHERE id = 1`),
        ).rejects.toMatchObject({ code: PG.CHECK });
    });
});