import type { NewUserRecord } from '../repositories/users.repository';
import { hashPassword } from '../utils/password';
import { createUserSchema } from '../validations/users.validation';

export type BootstrapInput = { nombre: string; email: string; password: string; confirmation: string };
export class BootstrapValidationError extends Error {}

export async function initializeFirstAdmin(repository: { createIfEmpty(user: NewUserRecord): Promise<boolean> }, input: BootstrapInput): Promise<boolean> {
  if (input.password !== input.confirmation) throw new BootstrapValidationError('Las contraseñas no coinciden.');
  const parsed = createUserSchema.safeParse({ nombre: input.nombre, email: input.email, password: input.password, rol: 'administrador' });
  if (!parsed.success) throw new BootstrapValidationError('Los datos ingresados no son válidos.');
  const { nombre, email, rol, password } = parsed.data;
  const passwordHash = await hashPassword(password);
  return repository.createIfEmpty({ nombre, email, rol, passwordHash });
}
