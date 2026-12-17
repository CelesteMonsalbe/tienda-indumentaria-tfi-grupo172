import { useEffect, useState } from 'react';
import { apiGet } from '../api/client';
import { useAuth } from '../auth/AuthContext';

type Estado = 'cargando' | 'ok' | 'error';

export function Inicio() {
    const { usuario } = useAuth();
    const [api, setApi] = useState<Estado>('cargando');

    // Comprueba que el frontend llega al backend (GET /api/health).
    useEffect(() => {
        apiGet('/health')
            .then(() => setApi('ok'))
            .catch(() => setApi('error'));
    }, []);

    return (
        <section>
            <h2>Hola, {usuario?.nombre}</h2>
            <p>
                Conexión con el backend:{' '}
                {api === 'cargando' && 'comprobando…'}
                {api === 'ok' && <strong className="ok">conectado</strong>}
                {api === 'error' && <strong className="error">sin conexión (¿está corriendo el backend?)</strong>}
            </p>
        </section>
    );
}