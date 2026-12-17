import { createContext, useContext, useState, type ReactNode } from 'react';

export type Rol = 'administrador' | 'operativo';

export interface Usuario {
    nombre: string;
    email: string;
    rol: Rol;
}

interface AuthValue {
    usuario: Usuario | null;
    login: (email: string, password: string) => Promise<void>;
    logout: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

// PROVISORIO: el backend todavía no tiene /api/auth/login.
// Usa los usuarios del seed para poder armar las pantallas por rol.
// Cuando exista el endpoint, solo cambia el cuerpo de login().
const USUARIOS_DE_PRUEBA: Usuario[] = [
    { nombre: 'Dueño', email: 'admin@tienda.com', rol: 'administrador' },
    { nombre: 'Vendedora 1', email: 'vendedora1@tienda.com', rol: 'operativo' },
];

export function AuthProvider({ children }: { children: ReactNode }) {
    const [usuario, setUsuario] = useState<Usuario | null>(null);

    async function login(email: string, _password: string) {
        const encontrado = USUARIOS_DE_PRUEBA.find((u) => u.email === email.trim().toLowerCase());
        if (!encontrado) throw new Error('Email o contraseña incorrectos');
        setUsuario(encontrado);
    }

    function logout() {
        setUsuario(null);
    }

    return <AuthContext.Provider value={{ usuario, login, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
    return ctx;
}