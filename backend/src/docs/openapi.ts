// La especificación refleja los contratos HTTP; la validación efectiva está en Zod.
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: object) => ({ 'application/json': { schema } });
const body = (name: string) => ({ required: true, content: json(ref(name)) });
const response = (description: string, name: string) => ({ description, content: json(ref(name)) });
const error = (description: string, message: string) => ({ description, content: { 'application/json': { schema: ref('Error'), example: { error: message } } } });
const errors = {
  400: error('Datos inválidos o JSON mal formado.', 'Datos inválidos'),
  401: error('Credenciales o sesión inválidas.', 'Credenciales o sesión inválidas'),
  403: error('Origen no autorizado o permisos insuficientes.', 'Acceso denegado'),
  404: error('Usuario inexistente.', 'Usuario no encontrado'),
  409: error('Correo duplicado o último administrador activo.', 'El correo ya está registrado'),
  413: error('El cuerpo supera 100 KB.', 'Cuerpo de solicitud demasiado grande'),
  429: error('Límite de intentos de login.', 'Demasiados intentos'),
  500: error('Error interno.', 'Error interno del servidor'),
};
const secured = [{ cookieSession: [] }];
const id = { name: 'id', in: 'path', required: true, description: 'Entero positivo hasta 2147483647, sin ceros iniciales.', schema: { type: 'integer', minimum: 1, maximum: 2147483647 }, example: 1 };
const origin = 'Las escrituras requieren Origin presente y autorizado en CORS_ORIGINS; el navegador establece esta cabecera.';
const common = 'Administración exclusiva del rol administrador. Se revalida el actor en las escrituras. ';
const authUser = { type: 'object', required: ['id', 'nombre', 'email', 'rol'], properties: { id: { type: 'integer', example: 1 }, nombre: { type: 'string', example: 'Usuario de prueba' }, email: { type: 'string', format: 'email', example: 'usuario@example.invalid' }, rol: ref('Role') } };
const name = { type: 'string', description: 'Se recortan espacios exteriores; máximo 100 puntos de código y sin carácter NUL.', example: 'Usuario de prueba' };
const email = { type: 'string', format: 'email', maxLength: 150, description: 'ASCII; se recortan espacios exteriores y se normaliza a minúsculas.', example: 'usuario@example.invalid' };
const newPassword = { type: 'string', format: 'password', minLength: 15, maxLength: 128, description: 'Entre 15 y 128 puntos de código; se conserva exactamente.', example: 'clave ficticia de prueba' };
const strictObject = (properties: object, required: string[]) => ({ type: 'object', additionalProperties: false, ...(required.length ? { required } : {}), properties });

export const openapi = {
  openapi: '3.0.3',
  info: { title: 'API de tienda de indumentaria', version: '0.1.0', description: 'Sesiones con cookie HttpOnly; no se devuelve el JWT en JSON. Frontend y backend deben ser del mismo sitio; usar credentials: include y CORS con credenciales. Las sesiones duran 30 minutos por defecto (1–60 configurables), no se renuevan automáticamente y pueden revocarse. El login limita a 10 intentos por IP cada 15 minutos, en memoria por instancia.' },
  servers: [{ url: '/' }],
  tags: [{ name: 'Salud' }, { name: 'Autenticación' }, { name: 'Usuarios' }],
  paths: {
    '/api/health': { get: { tags: ['Salud'], summary: 'Comprobar la API', description: 'Público; no comprueba la base.', responses: { 200: response('API disponible.', 'Health'), 500: errors[500] } } },
    '/api/health/db': { get: { tags: ['Salud'], summary: 'Comprobar conexión con PostgreSQL', description: 'Público; ejecuta SELECT 1, sin validar tablas ni permisos de negocio.', responses: { 200: response('Conexión disponible.', 'Health'), 503: error('Base no disponible.', 'Base de datos no disponible'), 500: errors[500] } } },
    '/api/auth/login': { post: { tags: ['Autenticación'], summary: 'Iniciar sesión', description: `Público para administrador y operativo. Devuelve información pública y establece la cookie; credenciales incorrectas, cuenta inexistente o inactiva reciben 401. ${origin}`, requestBody: body('Login'), responses: { 200: { ...response('Inicio de sesión correcto.', 'AuthUserResponse'), headers: { 'Set-Cookie': { description: 'Cookie HttpOnly tienda_session; SameSite=Lax y Secure en producción.', schema: { type: 'string' } } } }, 400: errors[400], 401: errors[401], 403: error('Origen no autorizado.', 'Origen no autorizado'), 413: errors[413], 429: errors[429], 500: errors[500] } } },
    '/api/auth/logout': { post: { tags: ['Autenticación'], summary: 'Cerrar sesión', description: `Público e idempotente; revoca la sesión válida indicada por la cookie y elimina la cookie. ${origin}`, responses: { 204: { description: 'Sesión cerrada o ya inexistente.' }, 400: errors[400], 403: error('Origen no autorizado.', 'Origen no autorizado'), 413: errors[413], 500: errors[500] } } },
    '/api/auth/me': { get: { tags: ['Autenticación'], summary: 'Consultar usuario autenticado', description: 'Acceso para administrador y operativo con sesión válida.', security: secured, responses: { 200: response('Usuario autenticado.', 'AuthUserResponse'), 401: errors[401], 500: errors[500] } } },
    '/api/auth/password': { patch: { tags: ['Autenticación'], summary: 'Cambiar contraseña propia', description: `Acceso para administrador y operativo. Verifica la contraseña actual, rechaza reutilizarla y revoca todas las sesiones; requiere iniciar sesión nuevamente. ${origin}`, security: secured, requestBody: body('ChangePassword'), responses: { 204: { description: 'Contraseña modificada; cookie eliminada.' }, 400: errors[400], 401: errors[401], 403: error('Origen no autorizado.', 'Origen no autorizado'), 413: errors[413], 500: errors[500] } } },
    '/api/users': {
      get: { tags: ['Usuarios'], summary: 'Listar usuarios', description: `${common}Orden ascendente por ID; recuento y página corresponden a la misma instantánea. Se rechazan parámetros desconocidos; (page - 1) * limit no puede superar 2147483647.`, security: secured, parameters: [
        { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 2147483647, default: 1 }, description: 'Entero decimal sin ceros iniciales.' },
        { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 }, description: 'Entero decimal sin ceros iniciales.' },
        { name: 'rol', in: 'query', schema: ref('Role') }, { name: 'activo', in: 'query', schema: { type: 'string', enum: ['true', 'false'] } },
      ], responses: { 200: response('Página de usuarios.', 'UsersPage'), 400: errors[400], 401: errors[401], 403: errors[403], 500: errors[500] } },
      post: { tags: ['Usuarios'], summary: 'Crear usuario', description: `${common}La cuenta se crea activa y sin sesión. ${origin}`, security: secured, requestBody: body('CreateUser'), responses: { 201: response('Usuario creado.', 'UserResponse'), 400: errors[400], 401: errors[401], 403: errors[403], 409: errors[409], 413: errors[413], 500: errors[500] } },
    },
    '/api/users/{id}': {
      get: { tags: ['Usuarios'], summary: 'Consultar usuario', description: `${common}Incluye cuentas activas e inactivas.`, security: secured, parameters: [id], responses: { 200: response('Usuario encontrado.', 'UserResponse'), 400: errors[400], 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500] } },
      patch: { tags: ['Usuarios'], summary: 'Modificar usuario', description: `${common}Un cambio efectivo de rol revoca las sesiones; no se permite degradar al último administrador activo. ${origin}`, security: secured, parameters: [id], requestBody: body('UpdateUser'), responses: { 200: response('Usuario actualizado.', 'UserResponse'), 400: errors[400], 401: errors[401], 403: errors[403], 404: errors[404], 409: errors[409], 413: errors[413], 500: errors[500] } },
    },
    '/api/users/{id}/status': { patch: { tags: ['Usuarios'], summary: 'Activar o desactivar usuario', description: `${common}Desactivar revoca sesiones; reactivar no las restaura. No se puede desactivar al último administrador activo. ${origin}`, security: secured, parameters: [id], requestBody: body('UserStatus'), responses: { 200: response('Estado actualizado.', 'UserResponse'), 400: errors[400], 401: errors[401], 403: errors[403], 404: errors[404], 409: errors[409], 413: errors[413], 500: errors[500] } } },
    '/api/users/{id}/password': { patch: { tags: ['Usuarios'], summary: 'Restablecer contraseña de otro usuario', description: `${common}Se revocan todas sus sesiones, incluso si reutiliza la contraseña. No permite el restablecimiento de la cuenta propia. ${origin}`, security: secured, parameters: [id], requestBody: body('ResetPassword'), responses: { 204: { description: 'Contraseña restablecida.' }, 400: errors[400], 401: errors[401], 403: errors[403], 404: errors[404], 413: errors[413], 500: errors[500] } } },
  },
  components: {
    securitySchemes: { cookieSession: { type: 'apiKey', in: 'cookie', name: 'tienda_session', description: 'Cookie HttpOnly administrada por el navegador tras login; no copiar el JWT manualmente.' } },
    schemas: {
      Role: { type: 'string', enum: ['administrador', 'operativo'], example: 'operativo' },
      Error: strictObject({ error: { type: 'string', example: 'Datos inválidos' } }, ['error']),
      Health: strictObject({ status: { type: 'string', enum: ['ok'], example: 'ok' } }, ['status']),
      AuthUser: authUser,
      User: { ...authUser, required: [...authUser.required, 'activo', 'creado_en'], properties: { ...authUser.properties, activo: { type: 'boolean', example: true }, creado_en: { type: 'string', description: 'Fecha y hora sin zona, con seis decimales.', example: '2026-01-01T10:00:00.000000' } } },
      AuthUserResponse: strictObject({ user: ref('AuthUser') }, ['user']),
      UserResponse: strictObject({ user: ref('User') }, ['user']),
      UsersPage: strictObject({ data: { type: 'array', items: ref('User') }, pagination: strictObject({ page: { type: 'integer', example: 1 }, limit: { type: 'integer', example: 20 }, total: { type: 'integer', example: 1 }, totalPages: { type: 'integer', example: 1 } }, ['page', 'limit', 'total', 'totalPages']) }, ['data', 'pagination']),
      Login: strictObject({ email: { type: 'string', format: 'email', maxLength: 150, example: 'usuario@example.invalid', description: 'Se recorta y normaliza a minúsculas.' }, password: { type: 'string', format: 'password', minLength: 1, maxLength: 512, example: 'clave ficticia de prueba' } }, ['email', 'password']),
      ChangePassword: strictObject({ currentPassword: { type: 'string', format: 'password', minLength: 1, maxLength: 512, example: 'clave ficticia anterior' }, newPassword }, ['currentPassword', 'newPassword']),
      CreateUser: strictObject({ nombre: name, email, rol: ref('Role'), password: newPassword }, ['nombre', 'email', 'rol', 'password']),
      UpdateUser: { ...strictObject({ nombre: name, email, rol: ref('Role') }, []), minProperties: 1 },
      UserStatus: strictObject({ activo: { type: 'boolean', example: false } }, ['activo']),
      ResetPassword: strictObject({ newPassword }, ['newPassword']),
    },
  },
};
