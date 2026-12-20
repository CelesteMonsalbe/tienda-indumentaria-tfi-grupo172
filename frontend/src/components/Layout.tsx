import { NavLink, Outlet } from 'react-router-dom';
import { useAuth, type Rol } from '../auth/AuthContext';

interface ItemMenu {
    ruta: string;
    texto: string;
    roles: Rol[];
}

const MENU: ItemMenu[] = [
    { ruta: '/', texto: 'Inicio', roles: ['administrador', 'operativo'] },
    { ruta: '/productos', texto: 'Productos y stock', roles: ['administrador', 'operativo'] },
    { ruta: '/ventas', texto: 'Ventas', roles: ['administrador', 'operativo'] },
    { ruta: '/pedidos', texto: 'Pedidos de clientes', roles: ['administrador', 'operativo'] },
    { ruta: '/ingresos', texto: 'Ingresos de mercadería', roles: ['administrador', 'operativo'] },
    { ruta: '/reportes', texto: 'Reportes', roles: ['administrador'] },
    { ruta: '/usuarios', texto: 'Usuarios', roles: ['administrador'] },
];

export function Layout() {
    const { usuario, logout } = useAuth();
    if (!usuario) return null;

    return (
        <div className="layout">
            <aside className="sidebar">
                <h1 className="marca">Tienda</h1>
                <nav>
                    {MENU.filter((item) => item.roles.includes(usuario.rol)).map((item) => (
                        <NavLink key={item.ruta} to={item.ruta} end={item.ruta === '/'}>
                            {item.texto}
                        </NavLink>
                    ))}
                </nav>
                <div className="sesion">
                    <span>{usuario.nombre}</span>
                    <small>{usuario.rol}</small>
                    <button onClick={logout}>Cerrar sesión</button>
                </div>
            </aside>
            <main className="contenido">
                <Outlet />
            </main>
        </div>
    );
}