const BASE_URL = import.meta.env.VITE_API_URL ?? '';

export class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
        super(message);
        this.status = status;
    }
}

/**
 * Llama a la API y devuelve el JSON de la respuesta.
 * - credentials: 'include' manda la cookie de sesión (tienda_session).
 * - Si la respuesta no es 2xx, lanza ApiError con el mensaje del backend ({ error: '...' }).
 */
export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
    const res = await fetch(`${BASE_URL}/api${path}`, {
        method: options.method ?? 'GET',
        credentials: 'include',
        headers: options.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new ApiError(res.status, data?.error ?? `Error ${res.status}`);
    }
    // 204 No Content (logout, cambio de contraseña): no hay cuerpo.
    if (res.status === 204) return undefined as T;
    return res.json() as Promise<T>;
}