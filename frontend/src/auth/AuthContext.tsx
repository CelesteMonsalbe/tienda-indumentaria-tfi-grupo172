import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from '../api/client';

export type Rol = 'administrador' | 'operativo';

export interface Usuario {
    id: number;
    nombre: string;
    email: string;
    rol: Rol;
}

interface AuthValue {
    usuario: Usuario | null;
    cargando: boolean;
    login: (email: string, password: string) => Promise<void>;
    logout: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
    const [usuario, setUsuario] = useState<Usuario | null>(null);
    const [cargando, setCargando] = useState(true);

    // Al abrir o recargar la página, pregunta si la cookie de sesión sigue siendo válida.
    useEffect(() => {
        api<{ user: Usuario }>('/auth/me')
            .then((r) => setUsuario(r.user))
            .catch(() => setUsuario(null)) // 401 = no hay sesión
            .finally(() => setCargando(false));
    }, []);

    async function login(email: string, password: string) {
        const r = await api<{ user: Usuario }>('/auth/login', { method: 'POST', body: { email, password } });
        setUsuario(r.user);
    }

    async function logout() {
        try {
            await api('/auth/logout', { method: 'POST' });
        } finally {
            setUsuario(null);
        }
    }

    return (
        <AuthContext.Provider value={{ usuario, cargando, login, logout }}>{children}</AuthContext.Provider>
    );
}

export function useAuth(): AuthValue {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
    return ctx;
}