# Backend

API REST con Node.js 22, Express, TypeScript y PostgreSQL 15 o superior. Las capas están en `src/routes`, `controllers`, `services`, `repositories`, `middlewares` y `config`.

## Configuración local

Desde `backend/`, ejecutar `npm ci`, copiar `.env.example` a `.env` y completar los valores locales. `CORS_ORIGINS` contiene orígenes exactos separados por comas, sin rutas ni barra final. `PORT` y `DB_PORT` deben estar entre 1 y 65535. `.env` no debe versionarse.

```powershell
Copy-Item .env.example .env
npm ci
npm run dev
```

La base existente debe tener aplicados los scripts de `database/`; esta API no los ejecuta ni modifica el esquema. El pool se conecta al recibir la primera consulta. `GET /api/health` comprueba la API; `GET /api/health/db` ejecuta `SELECT 1` y responde 503 si falla, sin revelar el error. Estas rutas son públicas y no comprueban tablas, permisos de negocio ni integridad de datos.

## Usuario de base de datos

Para esta fase, solicitar al administrador de PostgreSQL un usuario de aplicación con login, sin privilegios de superusuario, creación de bases o roles, y únicamente `CONNECT` sobre la base; `SELECT 1` no requiere acceso a tablas. Configurar su contraseña mediante un mecanismo seguro y local, sin guardarla en archivos versionados. Los permisos sobre esquema, tablas y secuencias necesarios para módulos futuros deberán concederse de manera específica tras definir sus operaciones. No usar `postgres` como usuario definitivo.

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

No hay autenticación ni módulos funcionales en esta fase. CORS restringe qué orígenes pueden leer respuestas desde un navegador; no es autenticación ni impide solicitudes directas. Para despliegue público debe evaluarse la exposición de los endpoints de salud y la configuración segura de conexión PostgreSQL según el proveedor.

## Pendientes técnicos

- Antes del despliegue, definir TLS para PostgreSQL según el proveedor y evaluar la exposición de los endpoints de salud.
- Mejorar el cierre del servidor y del pool con un tiempo máximo de espera y pruebas de apagado.
- Incorporar registro interno de errores sanitizado, sin credenciales ni información sensible.
- Ampliar las pruebas del middleware de errores y agregar una integración automatizada con PostgreSQL en un entorno de pruebas aislado.
