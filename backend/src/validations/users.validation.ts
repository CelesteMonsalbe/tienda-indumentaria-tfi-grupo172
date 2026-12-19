import { z } from 'zod';
import { validateNewPassword } from '../utils/password';

const role = z.enum(['administrador', 'operativo']);
const id = z.string().regex(/^[1-9]\d*$/).refine((value) => Number.isSafeInteger(Number(value)) && Number(value) <= 2147483647).transform(Number);
const name = z.string().trim().refine((value) => value.length > 0 && !value.includes('\0') && Array.from(value).length <= 100);
// Comprobar ASCII antes de convertir a minúsculas evita aceptar equivalentes Unicode.
const email = z.string().trim().refine((value) => /^[\x21-\x7e]+$/.test(value) && value.length <= 150).pipe(z.string().email()).transform((value) => value.toLowerCase());
const password = z.string().refine((value) => {
  try { validateNewPassword(value); return true; } catch { return false; }
});
const paginationInteger = z.string().regex(/^[1-9]\d*$/).refine((value) => Number.isSafeInteger(Number(value)) && Number(value) <= 2147483647).transform(Number);

export const userIdParamsSchema = z.object({ id }).strict();
export const listUsersQuerySchema = z.object({
  page: paginationInteger.optional().default(1),
  limit: paginationInteger.refine((value) => value <= 100).optional().default(20),
  rol: role.optional(),
  activo: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
}).strict().refine(({ page, limit }) => (page - 1) * limit <= 2147483647, { message: 'Página fuera de rango' });
export const getUserParamsSchema = userIdParamsSchema;
export const createUserSchema = z.object({ nombre: name, email, rol: role, password }).strict();
export const updateUserSchema = z.object({ nombre: name.optional(), email: email.optional(), rol: role.optional() }).strict().refine((value) => Object.keys(value).length > 0, { message: 'Se requiere al menos un campo' });
export const updateUserStatusSchema = z.object({ activo: z.boolean() }).strict();
export const resetUserPasswordSchema = z.object({ newPassword: password }).strict();
