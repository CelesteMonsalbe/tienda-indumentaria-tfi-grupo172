const BASE_URL = import.meta.env.VITE_API_URL ?? '';

export class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
        super(message);
        this.status = status;
    }
}

/** GET a la API. Lanza ApiError si la respuesta no es 2xx. */
export async function apiGet<T>(path: string): Promise<T> {
    const res = await fetch(`${BASE_URL}/api${path}`);
    if (!res.ok) throw new ApiError(res.status, `Error ${res.status} en ${path}`);
    return res.json() as Promise<T>;
}