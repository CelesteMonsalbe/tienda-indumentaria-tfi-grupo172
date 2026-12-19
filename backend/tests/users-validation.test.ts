import { describe, expect, it } from 'vitest';
import { createUserSchema, getUserParamsSchema, listUsersQuerySchema, resetUserPasswordSchema, updateUserSchema, updateUserStatusSchema } from '../src/validations/users.validation';
import { toUserDto } from '../src/types/users';

const valid = { nombre: '  María  del  Sol  ', email: '  TEST@EXAMPLE.COM  ', rol: 'operativo', password: 'contraseña ficticia segura' };
describe('contratos de usuarios', () => {
  it('valida y normaliza el alta sin aceptar estado ni campos adicionales', () => {
    expect(createUserSchema.parse(valid)).toEqual({ ...valid, nombre: 'María  del  Sol', email: 'test@example.com' });
    expect(createUserSchema.safeParse({ ...valid, activo: true }).success).toBe(false);
    for (const value of ['mal', 'K@example.com', 'test@ejemplo.ñ', 'a'.repeat(151) + '@e.com']) {
      expect(createUserSchema.safeParse({ ...valid, email: value }).success).toBe(false);
    }
    expect(createUserSchema.safeParse({ ...valid, nombre: '😀'.repeat(100) }).success).toBe(true);
    expect(createUserSchema.safeParse({ ...valid, nombre: '😀'.repeat(101) }).success).toBe(false);
    expect(createUserSchema.safeParse({ ...valid, nombre: '  ' }).success).toBe(false);
    expect(createUserSchema.safeParse({ ...valid, rol: 'otro' }).success).toBe(false);
  });
  it('valida los identificadores y los parámetros de lista', () => {
    for (const value of ['0', '-1', '01', '1.5', '2147483648']) expect(getUserParamsSchema.safeParse({ id: value }).success).toBe(false);
    expect(getUserParamsSchema.parse({ id: '2147483647' }).id).toBe(2147483647);
    expect(listUsersQuerySchema.parse({})).toEqual({ page: 1, limit: 20 });
    expect(listUsersQuerySchema.parse({ page: '2', limit: '100', rol: 'administrador', activo: 'false' })).toEqual({ page: 2, limit: 100, rol: 'administrador', activo: false });
    for (const query of [{ page: '0' }, { limit: '101' }, { activo: '1' }, { extra: 'x' }, { page: '2147483647', limit: '100' }]) expect(listUsersQuerySchema.safeParse(query).success).toBe(false);
  });
  it('exige parches estrictos y la política de contraseñas existente', () => {
    expect(updateUserSchema.safeParse({}).success).toBe(false);
    expect(updateUserSchema.safeParse({ rol: 'administrador' }).success).toBe(true);
    expect(updateUserSchema.safeParse({ activo: true }).success).toBe(false);
    expect(updateUserStatusSchema.safeParse({ activo: 'false' }).success).toBe(false);
    expect(updateUserStatusSchema.safeParse({ activo: false }).success).toBe(true);
    expect(resetUserPasswordSchema.safeParse({ newPassword: 'a'.repeat(14) }).success).toBe(false);
    expect(resetUserPasswordSchema.safeParse({ newPassword: '😀'.repeat(128) }).success).toBe(true);
    expect(resetUserPasswordSchema.safeParse({ newPassword: 'a'.repeat(129) }).success).toBe(false);
  });
  it('proyecta solo campos públicos, incluso si la fila contiene datos adicionales', () => {
    const row = { id: 1, nombre: 'A', email: 'a@example.com', rol: 'operativo' as const, activo: true, creado_en: '2026-12-08 12:00:00', password_hash: 'ficticio' };
    expect(toUserDto(row)).toEqual({ id: 1, nombre: 'A', email: 'a@example.com', rol: 'operativo', activo: true, creado_en: '2026-12-08 12:00:00' });
  });
});
