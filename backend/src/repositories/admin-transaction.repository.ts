import type { Pool, PoolClient } from 'pg';
import { withTransaction } from '../config/transaction';
import { HttpError } from '../middlewares/error-handler';
import type { AuthIdentity, Role } from '../types/auth';

// Clave reservada para serializar cambios del conjunto de administradores.
export const ADMIN_LOCK_KEY: readonly [number, number] = [172, 1];
type LockedUser = { id: number; rol: Role; activo: boolean };

export class AdminTransactionRepository {
  constructor(private readonly pool: Pool) {}

  async write<T>(actor: AuthIdentity, targetId: number | undefined, operation: (client: PoolClient, users: ReadonlyMap<number, LockedUser>) => Promise<T>): Promise<T> {
    return withTransaction(this.pool, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1, $2)', [...ADMIN_LOCK_KEY]);
      const ids = [...new Set([actor.user.id, ...(targetId === undefined ? [] : [targetId])])].sort((a, b) => a - b);
      const users = new Map<number, LockedUser>();
      for (const id of ids) {
        const result = await client.query<LockedUser>('SELECT id, rol, activo FROM usuario WHERE id = $1 FOR UPDATE', [id]);
        if (result.rows[0]) users.set(id, result.rows[0]);
      }
      const currentActor = users.get(actor.user.id);
      if (!currentActor || !currentActor.activo) throw new HttpError(401, 'Credenciales o sesión inválidas');
      if (currentActor.rol !== 'administrador') throw new HttpError(403, 'Acceso denegado');
      // Bloquear antes de verificar fecha: puede haber una espera por logout.
      const session = await client.query('SELECT id FROM sesion WHERE id = $1 AND usuario_id = $2 FOR UPDATE', [actor.sessionId, actor.user.id]);
      if (!session.rowCount) throw new HttpError(401, 'Credenciales o sesión inválidas');
      const valid = await client.query('SELECT id FROM sesion WHERE id = $1 AND usuario_id = $2 AND revocado_en IS NULL AND expira_en > clock_timestamp()', [actor.sessionId, actor.user.id]);
      if (!valid.rowCount) throw new HttpError(401, 'Credenciales o sesión inválidas');
      return operation(client, users);
    }, 'read committed');
  }

  async countActiveAdministrators(client: PoolClient): Promise<number> {
    const result = await client.query<{ total: string }>("SELECT count(*)::text AS total FROM usuario WHERE rol = 'administrador' AND activo = TRUE");
    const count = Number(result.rows[0]?.total);
    if (!Number.isSafeInteger(count) || count < 0) throw new Error('Recuento de administradores inválido');
    return count;
  }
}
