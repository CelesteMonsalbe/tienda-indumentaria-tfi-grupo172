import { useState, type SubmitEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

export function Login() {
    const { usuario, cargando, login } = useAuth();
    const navigate = useNavigate();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');

    if (cargando) return null;
    if (usuario) return <Navigate to="/" replace />;

    async function onSubmit(e: SubmitEvent<HTMLFormElement>) {
        e.preventDefault();
        setError('');
        try {
            await login(email, password);
            navigate('/', { replace: true });
        } catch (err) {
            setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión');
        }
    }

    return (
        <div className="login">
            <form onSubmit={onSubmit}>
                <h1>Iniciar sesión</h1>
                <label>
                    Email
                    <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
                </label>
                <label>
                    Contraseña
                    <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
                </label>
                {error && <p className="error">{error}</p>}
                <button type="submit">Ingresar</button>
            </form>
        </div>
    );
}