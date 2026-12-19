import type { Role } from './auth';

// Timestamp local de PostgreSQL, sin offset ni sufijo Z.
export interface UserDto {
  id: number;
  nombre: string;
  email: string;
  rol: Role;
  activo: boolean;
  creado_en: string;
}

// Proyección explícita: nunca copiar directamente filas de base a respuestas.
export function toUserDto(user: UserDto): UserDto {
  return { id: user.id, nombre: user.nombre, email: user.email, rol: user.rol, activo: user.activo, creado_en: user.creado_en };
}

export interface UsersPageDto {
  data: UserDto[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}
