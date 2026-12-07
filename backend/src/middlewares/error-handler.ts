import type { ErrorRequestHandler, RequestHandler } from 'express';

export class HttpError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

export const notFound: RequestHandler = (_req, _res, next) => next(new HttpError(404, 'Recurso no encontrado'));

export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  if (error instanceof SyntaxError && 'type' in error && error.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'JSON inválido' });
    return;
  }
  if (typeof error === 'object' && error !== null && 'type' in error && error.type === 'entity.too.large') {
    res.status(413).json({ error: 'Cuerpo de solicitud demasiado grande' });
    return;
  }
  res.status(500).json({ error: 'Error interno del servidor' });
};
