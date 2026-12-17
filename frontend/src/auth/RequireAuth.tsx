import { Navigate, Outlet } from 'react-router-dom';
import { useAuth, type Rol } from './AuthContext';

// Protege rutas: sin sesión va al login; con un rol no permitido vuelve al inicio.
// Ojo: esto solo ordena la interfaz. Los permisos reales los valida el backend.
export function RequireAuth({ roles }: { roles?: Rol[] }) {
    const { usuario } = useAuth();
    if (!usuario) return <Navigate to="/login" replace />;
    if (roles && !roles.includes(usuario.rol)) return <Navigate to="/" replace />;
    return <Outlet />;
}