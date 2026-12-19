# Backend

API REST con Node.js 22, Express, TypeScript y PostgreSQL 15 o superior. Las capas están en `src/routes`, `controllers`, `services`, `repositories`, `middlewares` y `config`.

## Configuración local

Desde `backend/`, ejecutar `npm ci`, copiar `.env.example` a `.env` y completar los valores locales. `CORS_ORIGINS` contiene orígenes exactos separados por comas, sin rutas ni barra final. `PORT` y `DB_PORT` deben estar entre 1 y 65535. `.env` no debe versionarse.

La configuración JWT exige `JWT_SECRET` en base64url sin relleno, generado
criptográficamente con al menos 32 bytes aleatorios; no basta elegir texto largo.
`JWT_ISSUER` y `JWT_AUDIENCE` son obligatorios y `JWT_EXPIRES_IN_MINUTES` vale
30 por defecto y admite de 1 a 60 minutos. El archivo de ejemplo deja el secreto vacío intencionalmente.
Ver [diseño de seguridad](../docs/arquitectura/autenticacion-y-autorizacion.md).

```powershell
Copy-Item .env.example .env
npm ci
npm run dev
```

La base existente debe tener aplicados los scripts de `database/`; esta API no los ejecuta ni modifica el esquema. El pool se conecta al recibir la primera consulta. `GET /api/health` comprueba la API; `GET /api/health/db` ejecuta `SELECT 1` y responde 503 si falla, sin revelar el error. Estas rutas son públicas y no comprueban tablas, permisos de negocio ni integridad de datos.

## Usuario de base de datos

Solicitar al administrador de PostgreSQL un usuario de aplicación sin privilegios de superusuario, creación de bases o roles. `SELECT 1` solo requiere conexión; el script de inicialización requiere también acceso al esquema y lectura y actualización de las columnas necesarias de `usuario`. Los permisos propuestos están en el [README de base de datos](../database/README.md). Configurar la contraseña de conexión de forma segura y local; no usar `postgres` como usuario definitivo.

## Comandos

```powershell
npm run dev        # desarrollo con recarga
npm run typecheck  # comprueba tipos de código y pruebas
npm test           # Vitest y Supertest, sin base real
npm run build      # genera dist/
npm start          # ejecuta dist/server.js
```

Comprobar manualmente, con el servidor iniciado:

```powershell
Invoke-RestMethod http://localhost:3000/api/health
Invoke-RestMethod http://localhost:3000/api/health/db
```

La API incluye autenticación y administración de usuarios; los módulos de negocio aún no están implementados. CORS no impide solicitudes directas. Para despliegue público debe evaluarse la exposición de salud y la conexión segura a PostgreSQL.

## Documentación interactiva de la API

Con `NODE_ENV=development`, después de configurar las variables locales e iniciar
el backend con `npm run dev`, acceder a `http://localhost:3000/api/docs/`.
La especificación OpenAPI 3.0.3 está en
`http://localhost:3000/api/docs/openapi.json`. Estas rutas no se habilitan en
producción ni en el entorno de pruebas por defecto. Swagger UI sirve sus recursos
localmente y no utiliza un validador remoto.

Para probar escrituras desde Swagger, agregar el origen exacto desde el que se
abre la interfaz a `CORS_ORIGINS`, por ejemplo `http://localhost:3000`, junto con
el origen del frontend si corresponde. `localhost` y `127.0.0.1` son orígenes
distintos. El navegador establece `Origin`; el backend rechaza escrituras con
origen ausente o no autorizado, incluidos login y logout. Swagger UI conserva la
cookie HttpOnly en el navegador, sin mostrar el JWT. La cookie es Secure en
producción; usar HTTPS y frontend/backend del mismo sitio en ese entorno.

Ejemplo de login desde el frontend, con datos ficticios y su origen permitido:

```js
await fetch('http://localhost:3000/api/auth/login', {
  method: 'POST', credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'usuario@example.invalid', password: 'clave ficticia de prueba' }),
});
```

Una solicitud autenticada reutiliza la cookie del navegador:

```js
const response = await fetch('http://localhost:3000/api/auth/me', { credentials: 'include' });
const { user } = await response.json();
```

Al incorporar endpoints, actualizar `src/docs/openapi.ts` junto con sus rutas y
validaciones, reutilizar los componentes existentes y agregar pruebas de contrato.
La suite unitaria valida la especificación localmente y compara rutas y métodos
con los routers; también deben revisarse los esquemas y ejemplos al cambiar un contrato.

## Administración de usuarios

Los seis endpoints requieren una sesión válida de administrador. `POST` y `PATCH`
también exigen `Origin` autorizado. Todas las respuestas, incluidos errores, incluyen
`Cache-Control: no-store`.

- `GET /api/users`: parámetros opcionales `page`, `limit`, `rol` y `activo`.
  Página inicial 1, límite inicial 20 y máximo 100; orden ascendente por ID.
  Devuelve `{data, pagination: {page, limit, total, totalPages}}`. Página vacía
  conserva el total de usuarios que coinciden con los filtros.
- `GET /api/users/:id`: devuelve `{user}` para usuarios activos o inactivos.
- `POST /api/users`: acepta exclusivamente `{nombre, email, rol, password}` y
  devuelve 201 con `{user}`. El usuario se crea activo, sin iniciar sesión.
- `PATCH /api/users/:id`: acepta al menos uno de `{nombre, email, rol}` y
  devuelve 200 con `{user}`. Un cambio efectivo de rol revoca las sesiones.
- `PATCH /api/users/:id/status`: acepta `{activo: boolean}` y devuelve 200 con
  `{user}`. Desactivar revoca sesiones; reactivar no restaura sesiones antiguas.
- `PATCH /api/users/:id/password`: acepta `{newPassword}` y devuelve 204 sin
  cuerpo. Restablece la contraseña y revoca las sesiones, incluso si se reutiliza
  la contraseña anterior. No permite al administrador restablecer la propia:
  usar `PATCH /api/auth/password`.

El objeto público contiene `id`, `nombre`, `email`, `rol`, `activo`, `creado_en`;
la fecha es texto sin zona, con seis decimales de segundo. Correo ASCII se
normaliza a minúsculas; nombre conserva espacios interiores. Se devuelve 400 por
entrada inválida, 401 sin autenticación válida, 403 por rol u origen no autorizado,
404 si el usuario no existe, 409 por correo duplicado y 500 genérico ante errores
internos. El cambio de rol o desactivación del último administrador activo devuelve
409. La autodesactivación o degradación está permitida si queda otro administrador
activo; las sesiones se revocan. Las operaciones sin cambios efectivos no revocan
sesiones. No se devuelven contraseñas ni hashes. La contraseña inicial la establece
el administrador y se comunica por canal seguro.

Las pruebas unitarias usan dobles; la suite de integración aislada verifica
consultas, privilegios y escenarios seleccionados de aislamiento y concurrencia.

## API de autenticación

Las solicitudes que modifican estado requieren `Origin` exacto incluido en
`CORS_ORIGINS`. La cookie `tienda_session` es HttpOnly, SameSite=Lax, Path=/ y
Secure en producción. El navegador debe enviar credenciales en solicitudes
entre orígenes. Todas las respuestas bajo `/api/auth` llevan `Cache-Control: no-store`.

| Método y ruta | Cuerpo JSON | Respuesta correcta |
|---|---|---|
| `POST /api/auth/login` | `{"email":"…","password":"…"}` | 200, `{ "user": { "id": 1, "nombre": "…", "email": "…", "rol": "administrador" } }` y cookie |
| `GET /api/auth/me` | — | 200, `{ "user": { "id": 1, "nombre": "…", "email": "…", "rol": "administrador" } }` |
| `POST /api/auth/logout` | — | 204 y eliminación de cookie; es idempotente |
| `PATCH /api/auth/password` | `{"currentPassword":"…","newPassword":"…"}` | 204, revoca todas las sesiones y elimina la cookie |

Datos inválidos devuelven 400; credenciales o sesión inválidas, 401; origen no
permitido o ausente, 403; cuerpo excesivo, 413; límite de login, 429; errores
internos, 500. No se devuelve JWT ni hash en JSON. Login admite 10 solicitudes
por IP en 15 minutos, incluyendo intentos con datos inválidos y exitosos.
El límite es en memoria por proceso, se reinicia y no se comparte entre instancias.
Express no confía en proxies por defecto: detrás de uno podría limitar por IP
del proxy. Antes de desplegar, configurar `trust proxy` de forma explícita según
la topología real y asegurar que el proxy limpie y establezca cabeceras de IP;
no confiar indiscriminadamente en cabeceras enviadas por clientes. Para múltiples
instancias usar un almacén compartido para el limitador.

## Primer administrador en una instalación nueva

Para una instalación nueva, preparar la base con `database/schema.sql`, sin
`seed.sql`, conceder los permisos de aplicación documentados y configurar el
entorno del backend. Desde `backend/`, en una terminal interactiva confiable:

```powershell
npm run init:admin
```

Ingresar nombre, correo y dos veces la contraseña, que se oculta y debe tener
entre 15 y 128 caracteres Unicode. No pasar argumentos al comando. El correo se
normaliza según las reglas de administración de usuarios. El comando crea un
administrador activo únicamente si no existe ningún usuario; devuelve código 1
si rechaza la operación o falla. No crea una sesión ni es una herramienta de
recuperación de cuentas. Después, iniciar sesión normalmente.

La comprobación y la inserción comparten una transacción READ COMMITTED y el
advisory lock `(172, 1)` utilizado por las escrituras administrativas. Esto
serializa inicializaciones y escritores que respetan ese protocolo, pero no
impide que una escritura SQL externa que no lo use inserte usuarios a la vez.
Restringir el acceso de escritura y no ejecutar cargas externas durante el
bootstrap. No se requieren permisos adicionales sobre la base.

## Inicialización de usuarios del seed

Con la base de desarrollo migrada, permisos de aplicación concedidos y las
variables de entorno configuradas, ejecutar desde `backend/` en una terminal
interactiva confiable:

```powershell
npm run init:seed-user
```

Ingresar uno de los dos correos del seed y una contraseña de 15 a 128 puntos
de código Unicode; se solicita dos veces sin mostrarla. La contraseña se
preserva exactamente, incluidos espacios. El script solo actualiza el hash de
ese usuario si aún contiene el marcador del seed. Si no existe o ya fue
inicializado, no actualiza nada. No pasar contraseñas como argumentos ni
guardarlas en el historial o archivos versionados. Repetir para el otro usuario.

Este comando solo reemplaza el marcador de contraseña de usuarios existentes
del seed; no crea usuarios. Para una instalación sin usuarios usar `init:admin`.

## Pendientes técnicos

- Antes del despliegue, definir TLS para PostgreSQL según el proveedor y evaluar la exposición de los endpoints de salud.
- Mejorar el cierre del servidor y del pool con un tiempo máximo de espera y pruebas de apagado.
- Incorporar registro interno de errores sanitizado, sin credenciales ni información sensible.
- Ampliar las pruebas del middleware de errores y realizar pruebas de carga antes del despliegue.

La suite de integración aislada está preparada y requiere aprovisionamiento manual;
ver [instrucciones de integración](tests/integration/README.md). No se ejecuta con
`npm test` ni utiliza `.env`.

Las pruebas unitarias se ejecutan con `npm test`; las de integración, con
`npm run test:integration` y únicamente en la base aislada configurada. En la
validación de cierre se aprobaron 133 pruebas unitarias y 21 de integración,
incluidas las de concurrencia entre logout y cambio de contraseña. También se
aprobaron las pruebas funcionales manuales y el bootstrap; la limpieza posterior
de la base de integración fue confirmada. Typecheck y build finalizaron
correctamente y `npm audit` no informó vulnerabilidades.

El cambio de contraseña propia bloquea usuario y luego sesión y comprueba su
vigencia con el reloj de PostgreSQL después de esperar. Si logout revocó primero,
se rechaza el cambio; si el cambio comprobó primero la sesión y sus credenciales,
puede completar la transacción aunque la sesión venza después. Logout es idempotente.

En el MVP se acepta mantener el bloqueo durante Argon2. El rate limiting es por
proceso y en memoria; antes de producción deben revisarse proxy confiable, TLS
para el servicio y PostgreSQL, capacidad y pruebas de carga. El apagado aún no
tiene plazo máximo y queda pendiente incorporar registro sanitizado de errores.
