import { Navigate, Outlet } from 'react-router-dom';
import { useAuth, type Rol } from './AuthContext';

// Protege rutas: sin sesión va al login; con un rol no permitido vuelve al inicio.
// Esto solo ordena la interfaz. Los permisos reales los valida el backend.
export function RequireAuth({ roles }: { roles?: Rol[] }) {
    const { usuario, cargando } = useAuth();
    if (cargando) return <p className="cargando">Cargando…</p>; // todavía no se sabe si hay sesión
    if (!usuario) return <Navigate to="/login" replace />;
    if (roles && !roles.includes(usuario.rol)) return <Navigate to="/" replace />;
    return <Outlet />;
}