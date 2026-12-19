import type { z } from 'zod';
import type { AuthIdentity } from '../types/auth';
import type { createUserSchema, updateUserSchema } from '../validations/users.validation';
import { hashPassword } from '../utils/password';
import { HttpError } from '../middlewares/error-handler';
import { UsersRepository, type UsersFilter } from '../repositories/users.repository';
import { AdminTransactionRepository } from '../repositories/admin-transaction.repository';

function translateEmailConflict(error: unknown): never {
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505' && 'constraint' in error && (error.constraint === 'usuario_email_key' || error.constraint === 'usuario_email_lower_uidx')) {
    throw new HttpError(409, 'El correo ya está registrado');
  }
  throw error;
}

export class UsersService {
  constructor(private readonly users: UsersRepository, private readonly transactions: AdminTransactionRepository) {}
  list(filter: UsersFilter) { return this.users.list(filter); }
  async get(id: number) {
    const user = await this.users.findById(id);
    if (!user) throw new HttpError(404, 'Usuario no encontrado');
    return user;
  }
  async create(actor: AuthIdentity, input: z.output<typeof createUserSchema>) {
    const passwordHash = await hashPassword(input.password);
    try {
      return await this.transactions.write(actor, undefined, (client) => this.users.insert(client, { nombre: input.nombre, email: input.email, rol: input.rol, passwordHash }));
    } catch (error) {
      translateEmailConflict(error);
    }
  }

  async update(actor: AuthIdentity, id: number, changes: z.output<typeof updateUserSchema>) {
    try {
      return await this.transactions.write(actor, id, async (client, locked) => {
        if (!locked.has(id)) throw new HttpError(404, 'Usuario no encontrado');
        const current = await this.users.findLocked(client, id);
        if (!current) throw new HttpError(404, 'Usuario no encontrado');
        const roleChanged = changes.rol !== undefined && changes.rol !== current.rol;
        if (roleChanged && current.activo && current.rol === 'administrador' && await this.transactions.countActiveAdministrators(client) <= 1) {
          throw new HttpError(409, 'Debe permanecer un administrador activo');
        }
        if ((changes.nombre === undefined || changes.nombre === current.nombre) &&
            (changes.email === undefined || changes.email === current.email) && !roleChanged) return current;
        const updated = await this.users.update(client, id, changes);
        if (roleChanged) await this.users.revokeSessions(client, id);
        return updated;
      });
    } catch (error) { translateEmailConflict(error); }
  }

  async updateStatus(actor: AuthIdentity, id: number, active: boolean) {
    return this.transactions.write(actor, id, async (client, locked) => {
      const target = locked.get(id);
      if (!target) throw new HttpError(404, 'Usuario no encontrado');
      const current = await this.users.findLocked(client, id);
      if (!current) throw new HttpError(404, 'Usuario no encontrado');
      if (current.activo === active) return current;
      if (!active && current.rol === 'administrador' && await this.transactions.countActiveAdministrators(client) <= 1) {
        throw new HttpError(409, 'Debe permanecer un administrador activo');
      }
      const updated = await this.users.updateStatus(client, id, active);
      if (!active) await this.users.revokeSessions(client, id);
      return updated;
    });
  }

  async resetPassword(actor: AuthIdentity, id: number, password: string): Promise<void> {
    // El rechazo propio ocurre antes del hash; no modifica datos ni revoca sesiones.
    if (actor.user.id === id) throw new HttpError(403, 'Usá el cambio de contraseña propia');
    const passwordHash = await hashPassword(password);
    await this.transactions.write(actor, id, async (client, locked) => {
      if (!locked.has(id)) throw new HttpError(404, 'Usuario no encontrado');
      await this.users.updatePassword(client, id, passwordHash);
      await this.users.revokeSessions(client, id);
    });
  }
}
