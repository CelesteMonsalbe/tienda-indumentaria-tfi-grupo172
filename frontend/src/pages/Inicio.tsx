import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';

type Estado = 'cargando' | 'ok' | 'error';

export function Inicio() {
    const { usuario } = useAuth();
    const [conexion, setConexion] = useState<Estado>('cargando');

    // Comprueba que el frontend llega al backend (GET /api/health).
    useEffect(() => {
        api('/health')
            .then(() => setConexion('ok'))
            .catch(() => setConexion('error'));
    }, []);

    return (
        <section>
            <h2>Hola, {usuario?.nombre}</h2>
            <p>
                Conexión con el backend:{' '}
                {conexion === 'cargando' && 'comprobando…'}
                {conexion === 'ok' && <strong className="ok">conectado</strong>}
                {conexion === 'error' && <strong className="error">sin conexión (¿está corriendo el backend?)</strong>}
            </p>
        </section>
    );
}