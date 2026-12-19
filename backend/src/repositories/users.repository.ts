import type { Pool, PoolClient } from 'pg';
import type { Role } from '../types/auth';
import { toUserDto, type UserDto, type UsersPageDto } from '../types/users';

export type UsersFilter = { page: number; limit: number; rol?: Role; activo?: boolean };
export type NewUserRecord = { nombre: string; email: string; rol: Role; passwordHash: string };
export type UserChanges = { nombre?: string; email?: string; rol?: Role };
const publicColumns = `u.id, u.nombre, u.email, u.rol, u.activo,
  to_char(u.creado_en, 'YYYY-MM-DD"T"HH24:MI:SS.US') AS creado_en`;

export class UsersRepository {
  constructor(private readonly pool: Pool) {}

  async list(filter: UsersFilter): Promise<UsersPageDto> {
    const offset = (filter.page - 1) * filter.limit;
    const result = await this.pool.query<{ total: string; id: number | null; nombre: string | null; email: string | null; rol: Role | null; activo: boolean | null; creado_en: string | null }>(
      `WITH filtrados AS (
        SELECT ${publicColumns} FROM usuario u
        WHERE ($1::rol_usuario IS NULL OR u.rol = $1::rol_usuario)
          AND ($2::boolean IS NULL OR u.activo = $2::boolean)
      ), total AS (SELECT count(*)::text AS total FROM filtrados)
      SELECT total.total, pagina.id, pagina.nombre, pagina.email, pagina.rol, pagina.activo, pagina.creado_en
      FROM total LEFT JOIN LATERAL (
        SELECT id, nombre, email, rol, activo, creado_en FROM filtrados ORDER BY id ASC LIMIT $3 OFFSET $4
      ) AS pagina ON TRUE ORDER BY pagina.id ASC`,
      [filter.rol ?? null, filter.activo ?? null, filter.limit, offset],
    );
    const total = Number(result.rows[0]?.total);
    if (!Number.isSafeInteger(total) || total < 0) throw new Error('Recuento inválido');
    const data = result.rows.filter((row) => row.id !== null).map((row) => toUserDto(row as UserDto));
    return { data, pagination: { page: filter.page, limit: filter.limit, total, totalPages: Math.ceil(total / filter.limit) } };
  }

  async findById(id: number): Promise<UserDto | null> {
    const result = await this.pool.query<UserDto>(`SELECT ${publicColumns} FROM usuario u WHERE u.id = $1`, [id]);
    return result.rows[0] ? toUserDto(result.rows[0]) : null;
  }

  // La fila ya fue bloqueada por el coordinador en la misma transacción.
  async findLocked(client: PoolClient, id: number): Promise<UserDto | null> {
    const result = await client.query<UserDto>(`SELECT ${publicColumns} FROM usuario u WHERE u.id = $1`, [id]);
    return result.rows[0] ? toUserDto(result.rows[0]) : null;
  }

  async update(client: PoolClient, id: number, changes: UserChanges): Promise<UserDto> {
    const result = await client.query<UserDto>(
      `UPDATE usuario AS u SET nombre = COALESCE($2, u.nombre), email = COALESCE($3, u.email), rol = COALESCE($4::rol_usuario, u.rol)
       WHERE u.id = $1 RETURNING ${publicColumns}`,
      [id, changes.nombre ?? null, changes.email ?? null, changes.rol ?? null],
    );
    if (!result.rows[0]) throw new Error('No se pudo actualizar el usuario');
    return toUserDto(result.rows[0]);
  }

  async updateStatus(client: PoolClient, id: number, active: boolean): Promise<UserDto> {
    const result = await client.query<UserDto>(`UPDATE usuario AS u SET activo = $2 WHERE u.id = $1 RETURNING ${publicColumns}`, [id, active]);
    if (!result.rows[0]) throw new Error('No se pudo actualizar el estado');
    return toUserDto(result.rows[0]);
  }

  async updatePassword(client: PoolClient, id: number, passwordHash: string): Promise<void> {
    await client.query('UPDATE usuario SET password_hash = $2 WHERE id = $1', [id, passwordHash]);
  }

  async revokeSessions(client: PoolClient, id: number): Promise<void> {
    await client.query('UPDATE sesion SET revocado_en = clock_timestamp() WHERE usuario_id = $1 AND revocado_en IS NULL', [id]);
  }

  async insert(client: PoolClient, user: NewUserRecord): Promise<UserDto> {
    const result = await client.query<UserDto>(
      `INSERT INTO usuario AS u (nombre, email, rol, password_hash)
       VALUES ($1, $2, $3, $4) RETURNING ${publicColumns}`,
      [user.nombre, user.email, user.rol, user.passwordHash],
    );
    if (!result.rows[0]) throw new Error('No se pudo crear el usuario');
    return toUserDto(result.rows[0]);
  }
}
