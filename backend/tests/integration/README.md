# Pruebas de integración aisladas

La suite requiere PostgreSQL 17 local y una base exclusiva. No lee `.env`, no
usa `DB_*` ni aplica `seed.sql`. Ejecuta cambios reales solo después de validar
configuración, base, usuario, esquema, marca e identidad de cada conexión. No
usar la base ni los roles de desarrollo. Aprovisionar una sola vez manualmente.

## 1. Restringir conexiones antes de crear credenciales

En `pg_hba.conf`, colocar reglas **antes de cualquier regla más amplia**. Ejemplo
para TCP IPv4 local con SCRAM; adaptar a la instalación y colocar antes de reglas
`host`, `hostssl` u otras que puedan coincidir:

```text
host tienda_indumentaria_integration_test tienda_integration_app     127.0.0.1/32 scram-sha-256
host tienda_indumentaria_integration_test tienda_integration_fixture 127.0.0.1/32 scram-sha-256
host all tienda_integration_app     0.0.0.0/0 reject
host all tienda_integration_fixture 0.0.0.0/0 reject
host all tienda_integration_app     ::/0 reject
host all tienda_integration_fixture ::/0 reject
```

Si existen conexiones locales por socket, agregar reglas `local all` de rechazo
para ambos roles antes de reglas `local` generales. En Windows normalmente se usa
TCP. Recargar configuración manualmente y comprobar, con un administrador, que
la primera regla coincidente sea la prevista y que se rechacen conexiones de
estos roles a otras bases. No se modifica automáticamente `pg_hba.conf` ni se
revocan permisos en otras bases. Los privilegios heredados de `PUBLIC`, membresías
de roles y reglas anteriores pueden permitir acceso; revisarlos expresamente.

## 2. Crear roles y base

Conectar manualmente `psql` a PostgreSQL como administrador del servidor y ejecutar:

```sql
CREATE ROLE tienda_integration_fixture LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE tienda_integration_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE DATABASE tienda_indumentaria_integration_test OWNER tienda_integration_fixture;
REVOKE ALL ON DATABASE tienda_indumentaria_integration_test FROM PUBLIC;
GRANT CONNECT ON DATABASE tienda_indumentaria_integration_test TO tienda_integration_app;
```

Usar `\password tienda_integration_fixture` y `\password tienda_integration_app`
en `psql` para establecer contraseñas independientes, sin escribirlas en SQL ni
en archivos versionados. El rol de fixtures es propietario solo de la base y
objetos de integración; el rol de aplicación no debe ser miembro de él.

## 3. Aplicar esquema y crear marca

Desde PowerShell, en el directorio `database/`, apuntando explícitamente al
servidor local y previa revisión del destino:

```powershell
$env:PGCLIENTENCODING = 'UTF8'
psql -X -W -h 127.0.0.1 -p 5432 -U tienda_integration_fixture -d tienda_indumentaria_integration_test -v ON_ERROR_STOP=1 -c 'SHOW client_encoding'
psql -X -W -h 127.0.0.1 -p 5432 -U tienda_integration_fixture -d tienda_indumentaria_integration_test -v ON_ERROR_STOP=1 -f schema.sql
```

No ejecutar `seed.sql` ni la migración 001: el esquema actual ya la incluye.
Crear manualmente una marca aleatoria de 32 bytes representada por 64 dígitos
hexadecimales minúsculos. La marca identifica el entorno, no es una contraseña.
Por ejemplo, en PowerShell ejecutar `node -p "require('node:crypto').randomBytes(32).toString('hex')"`
y conservar el resultado para el aprovisionamiento y la configuración de la suite.
En una sesión `psql` conectada **como fixture a la base de integración**, ejecutar:

```sql
CREATE TABLE public.integration_identity (
  id smallint PRIMARY KEY CHECK (id = 1),
  marker text NOT NULL CHECK (marker ~ '^[a-f0-9]{64}$')
);
\prompt 'Marca hexadecimal de integración: ' integration_marker
INSERT INTO public.integration_identity (id, marker) VALUES (1, :'integration_marker');
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO tienda_integration_app;
GRANT SELECT (id, marker) ON public.integration_identity TO tienda_integration_app;
GRANT SELECT (id, nombre, email, password_hash, rol, activo, creado_en) ON public.usuario TO tienda_integration_app;
GRANT INSERT (nombre, email, password_hash, rol, activo) ON public.usuario TO tienda_integration_app;
GRANT UPDATE (nombre, email, password_hash, rol, activo) ON public.usuario TO tienda_integration_app;
GRANT USAGE ON SEQUENCE public.usuario_id_seq TO tienda_integration_app;
GRANT SELECT (id, usuario_id, creado_en, expira_en, revocado_en) ON public.sesion TO tienda_integration_app;
GRANT INSERT (id, usuario_id, expira_en) ON public.sesion TO tienda_integration_app;
GRANT UPDATE (revocado_en) ON public.sesion TO tienda_integration_app;
GRANT USAGE ON TYPE public.rol_usuario TO tienda_integration_app;
```

No conceder DELETE, DDL, `pg_monitor` ni `pg_read_all_stats` al usuario de
aplicación. Comprobar manualmente los permisos heredados de PUBLIC y la ejecución
de funciones advisory. Las conexiones de observación usan el mismo rol de
aplicación; su visibilidad deberá comprobarse en esta instalación.

## 4. Variables de PowerShell y ejecución

Desde `backend/`, asignar explícitamente:

```powershell
$env:INTEGRATION_TESTS = '1'
$env:INTEGRATION_DB_HOST = '127.0.0.1'
$env:INTEGRATION_DB_PORT = '5432'
$env:INTEGRATION_DB_NAME = 'tienda_indumentaria_integration_test'
$env:INTEGRATION_DB_APP_USER = 'tienda_integration_app'
$env:INTEGRATION_DB_FIXTURE_USER = 'tienda_integration_fixture'
$env:INTEGRATION_DB_MARKER = Read-Host 'Marca hexadecimal creada manualmente'
$taskAppSecure = Read-Host 'Contraseña del rol de aplicación de integración' -AsSecureString
$taskFixtureSecure = Read-Host 'Contraseña del rol de fixtures de integración' -AsSecureString
$taskAppPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($taskAppSecure)
$taskFixturePtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($taskFixtureSecure)
try {
  $env:INTEGRATION_DB_APP_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($taskAppPtr)
  $env:INTEGRATION_DB_FIXTURE_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($taskFixturePtr)
  npm run test:integration
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($taskAppPtr)
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($taskFixturePtr)
  Remove-Item Env:INTEGRATION_DB_APP_PASSWORD, Env:INTEGRATION_DB_FIXTURE_PASSWORD -ErrorAction SilentlyContinue
  Remove-Variable taskAppSecure, taskFixtureSecure -ErrorAction SilentlyContinue
}
```

Las variables de entorno y cadenas existen temporalmente en memoria del proceso;
no transcribir la sesión ni imprimirlas. `npm test` ejecuta solo unitarias.
La suite genera un secreto JWT en memoria y no registra contraseñas ni tokens.

## Limpieza, recuperación y límites

La suite usa advisory lock de sesión `(172, 2)` para excluir otras ejecuciones y
verifica que siga en poder de la conexión exclusiva antes de modificar o limpiar.
Solo elimina sesiones y usuarios cuyos correos coincidan con el espacio reservado
`tfi-integration-<16 hex>-a|b@integration.invalid`; no usar ese espacio para
otros datos. También retira únicamente el trigger y función reservados
`tfi_integration_fail_revoke`. Ante interrupción, la próxima ejecución recupera
esos artefactos tras validar identidad y tomar el bloqueo. Si fallan las guardas,
no intenta limpiar. Después de la recuperación la suite exige que `usuario` esté
vacía y aborta si encuentra usuarios ajenos; no los elimina. No usa `TRUNCATE`
ni borra tablas completas.

Conexiones tienen límite de 5 s; sentencias 20 s; bloqueos 12 s; transacción
inactiva 25 s; cada test y hook 30 s. Esperas verifican `pg_blocking_pids` y
`wait_event`, incluyendo bloqueos indirectos en la cola; no dependen solo de
sleep. Las conexiones y transacciones se cierran en limpieza normal. Una caída
del proceso depende de PostgreSQL para cerrar sus conexiones y liberar bloqueos;
el siguiente arranque recupera los artefactos reservados. La prueba de expiración
natural espera la fecha real de PostgreSQL, con límite; una máquina demasiado
lenta puede producir un fallo de tiempo y no una conclusión de concurrencia.

Las garantías aplican solo cuando todos los escritores respetan el protocolo de
advisory lock y orden de filas. Los tests no prueban comportamientos de procesos
externos que lo omitan. Verificar también reloj, topología y permisos al desplegar.
