import { useEffect, useState, type SubmitEvent } from 'react';
import type { Rol } from '../auth/AuthContext';
import { useAuth } from '../auth/AuthContext';
import { cambiarEstado, crearUsuario, listarUsuarios, type PaginaUsuarios } from '../api/usuarios';

const FORM_VACIO = { nombre: '', email: '', rol: 'operativo' as Rol, password: '' };

export function Usuarios() {
    const { usuario: yo } = useAuth();
    const [pagina, setPagina] = useState<PaginaUsuarios | null>(null);
    const [numeroPagina, setNumeroPagina] = useState(1);
    const [error, setError] = useState('');
    const [form, setForm] = useState(FORM_VACIO);
    const [errorForm, setErrorForm] = useState('');
    const [guardando, setGuardando] = useState(false);

    async function cargar(page: number) {
        setError('');
        try {
            setPagina(await listarUsuarios(page));
        } catch (err) {
            setError(err instanceof Error ? err.message : 'No se pudo cargar la lista');
        }
    }

    useEffect(() => {
        void cargar(numeroPagina);
    }, [numeroPagina]);

    async function onCrear(e: SubmitEvent<HTMLFormElement>) {
        e.preventDefault();
        setErrorForm('');
        if (Array.from(form.password).length < 15) {
            setErrorForm('La contraseña debe tener al menos 15 caracteres');
            return;
        }
        setGuardando(true);
        try {
            await crearUsuario(form);
            setForm(FORM_VACIO);
            await cargar(numeroPagina);
        } catch (err) {
            // 409 = email ya registrado; 400 = datos inválidos
            setErrorForm(err instanceof Error ? err.message : 'No se pudo crear el usuario');
        } finally {
            setGuardando(false);
        }
    }

    async function onCambiarEstado(id: number, activo: boolean) {
        setError('');
        try {
            await cambiarEstado(id, activo);
            await cargar(numeroPagina);
        } catch (err) {
            // 409 = no se puede desactivar al último administrador activo
            setError(err instanceof Error ? err.message : 'No se pudo cambiar el estado');
        }
    }

    return (
        <section>
            <h2>Usuarios</h2>

            <form className="form-linea" onSubmit={onCrear}>
                <h3>Nuevo usuario</h3>
                <label>
                    Nombre
                    <input value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} required maxLength={100} />
                </label>
                <label>
                    Email
                    <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required maxLength={150} />
                </label>
                <label>
                    Rol
                    <select value={form.rol} onChange={(e) => setForm({ ...form, rol: e.target.value as Rol })}>
                        <option value="operativo">Operativo (vendedora)</option>
                        <option value="administrador">Administrador</option>
                    </select>
                </label>
                <label>
                    Contraseña inicial (mínimo 15 caracteres)
                    <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
                </label>
                {errorForm && <p className="error">{errorForm}</p>}
                <button type="submit" disabled={guardando}>{guardando ? 'Guardando…' : 'Crear usuario'}</button>
            </form>

            {error && <p className="error">{error}</p>}

            {pagina && (
                <>
                    <table className="tabla">
                        <thead>
                            <tr>
                                <th>Nombre</th>
                                <th>Email</th>
                                <th>Rol</th>
                                <th>Estado</th>
                                <th></th>
                            </tr>
                        </thead>
                        <tbody>
                            {pagina.data.map((u) => (
                                <tr key={u.id} className={u.activo ? '' : 'inactivo'}>
                                    <td>{u.nombre}{u.id === yo?.id && ' (vos)'}</td>
                                    <td>{u.email}</td>
                                    <td>{u.rol}</td>
                                    <td>{u.activo ? 'Activo' : 'Inactivo'}</td>
                                    <td>
                                        <button className="secundario" onClick={() => onCambiarEstado(u.id, !u.activo)}>
                                            {u.activo ? 'Desactivar' : 'Reactivar'}
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>

                    {pagina.pagination.totalPages > 1 && (
                        <div className="paginacion">
                            <button disabled={numeroPagina <= 1} onClick={() => setNumeroPagina(numeroPagina - 1)}>Anterior</button>
                            <span>Página {pagina.pagination.page} de {pagina.pagination.totalPages}</span>
                            <button disabled={numeroPagina >= pagina.pagination.totalPages} onClick={() => setNumeroPagina(numeroPagina + 1)}>Siguiente</button>
                        </div>
                    )}
                </>
            )}
        </section>
    );
}