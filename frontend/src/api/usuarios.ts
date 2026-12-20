import { api } from './client';
import type { Rol } from '../auth/AuthContext';

// Contrato de /api/users (solo administrador). Ver Swagger: /api/docs
export interface UsuarioAdmin {
    id: number;
    nombre: string;
    email: string;
    rol: Rol;
    activo: boolean;
    creado_en: string;
}

export interface PaginaUsuarios {
    data: UsuarioAdmin[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface NuevoUsuario {
    nombre: string;
    email: string;
    rol: Rol;
    password: string;
}

export function listarUsuarios(page = 1): Promise<PaginaUsuarios> {
    return api<PaginaUsuarios>(`/users?page=${page}&limit=20`);
}

export async function crearUsuario(datos: NuevoUsuario): Promise<UsuarioAdmin> {
    const r = await api<{ user: UsuarioAdmin }>('/users', { method: 'POST', body: datos });
    return r.user;
}

export async function cambiarEstado(id: number, activo: boolean): Promise<UsuarioAdmin> {
    const r = await api<{ user: UsuarioAdmin }>(`/users/${id}/status`, { method: 'PATCH', body: { activo } });
    return r.user;
}