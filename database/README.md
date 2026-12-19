# Base de datos — Sistema de gestión para tienda de indumentaria

## Requisitos
- PostgreSQL 15 o superior (el esquema usa `UNIQUE NULLS NOT DISTINCT`).
- Guardar todos los archivos SQL en UTF-8. En PowerShell, configurar y verificar
  la codificación del cliente antes de ejecutar archivos:

```powershell
$env:PGCLIENTENCODING = 'UTF8'
psql -X -v ON_ERROR_STOP=1 -d tienda_indumentaria_tfi -c "SHOW client_encoding"
```

El resultado debe ser `UTF8`. La variable se aplica a los procesos iniciados
desde esa sesión de PowerShell. Configurar UTF-8 no corrige datos previamente
almacenados de forma incorrecta; diagnosticarlos y corregirlos por separado.

## Instalación nueva

`schema.sql` es una instantánea completa que ya incluye la migración 001.
En una base vacía ejecutar el esquema y, opcionalmente, el seed; **no ejecutar
la migración 001 después**. El seed contiene hashes ficticios y no habilita login.

```bash
createdb tienda_indumentaria
psql -X -v ON_ERROR_STOP=1 -d tienda_indumentaria -c "SHOW client_encoding"
psql -X -v ON_ERROR_STOP=1 -d tienda_indumentaria -f schema.sql
psql -X -v ON_ERROR_STOP=1 -d tienda_indumentaria -f seed.sql   # opcional, datos de prueba
```

## Base existente anterior a la migración 001

No volver a ejecutar `schema.sql` ni `seed.sql` sobre una base existente. Antes
de migrar, respaldar la base, verificar que el esquema corresponde al anterior
y consultar duplicados sin alterar datos:

```sql
SELECT lower(email) AS email_normalizado, array_agg(id ORDER BY id) AS usuarios
FROM usuario
GROUP BY lower(email)
HAVING count(*) > 1;
```

Resolver cualquier conflicto de forma manual y acordada, sin eliminar ni fusionar
automáticamente. Desde `database/`, ejecutar una sola vez con un usuario autorizado
para modificar el esquema (no necesariamente el usuario de la aplicación):

```bash
psql -X -v ON_ERROR_STOP=1 -d tienda_indumentaria_tfi -f migrations/001_autenticacion_y_sesiones.sql
```

La migración es transaccional: bloquea escrituras en `usuario`, vuelve a detectar
duplicados y aborta por completo si encuentra alguno. No convierte correos existentes
ni cambia IDs o relaciones; agrega `activo = true` para usuarios existentes. El
bloqueo puede esperar a otras transacciones o bloquearlas: planificar una ventana
de mantenimiento. `psql` debe terminar con éxito antes de considerar aplicada la
migración. No hay un gestor automático de versiones: registrar manualmente su
aplicación y verificar el estado antes de ejecutarla; no es reejecutable. Una base
nueva creada desde el `schema.sql` actual comienza con 001 incorporada.

La unicidad usa `lower(email)` según las reglas de la intercalación de PostgreSQL;
el backend normalizará las nuevas escrituras y deberá usar el mismo criterio en
las búsquedas. Revisar manualmente correos antiguos con mayúsculas si se decide
normalizarlos: esta migración preserva su valor. Los permisos de `tienda_app` para
consultar usuarios y leer, crear y revocar sesiones deberán otorgarse por separado,
con privilegios mínimos una vez implementadas las consultas.

## Permisos propuestos para autenticación y usuarios

Las siguientes sentencias son una propuesta para ejecutar posteriormente por
un administrador, una vez confirmadas las consultas del backend; no forman
parte de la migración. Suponen base y rol existentes. Revisar también permisos
heredados o concedidos a `PUBLIC`, que estos `GRANT` no eliminan.

```sql
GRANT CONNECT ON DATABASE tienda_indumentaria_tfi TO tienda_app;
GRANT USAGE ON SCHEMA public TO tienda_app;
GRANT SELECT (id, nombre, email, password_hash, rol, activo, creado_en)
  ON TABLE public.usuario TO tienda_app;
GRANT INSERT (nombre, email, password_hash, rol, activo)
  ON TABLE public.usuario TO tienda_app;
GRANT UPDATE (nombre, email, password_hash, rol, activo)
  ON TABLE public.usuario TO tienda_app;
GRANT USAGE ON SEQUENCE public.usuario_id_seq TO tienda_app;
GRANT SELECT (id, usuario_id, creado_en, expira_en, revocado_en)
  ON TABLE public.sesion TO tienda_app;
GRANT INSERT (id, usuario_id, expira_en) ON TABLE public.sesion TO tienda_app;
GRANT UPDATE (revocado_en) ON TABLE public.sesion TO tienda_app;
```

No incluyen `DELETE`, DDL, administración ni acceso global. La aplicación debe
generar el UUID y usar el valor predeterminado de `creado_en`. Las consultas
concretas podrían necesitar ajustes si seleccionan o escriben otras columnas.
Los privilegios de PostgreSQL no sustituyen el control RBAC del backend.

## Conexión desde el backend

El backend se conecta con estas variables de entorno (ver `.env.example` en `/backend`):

```
DB_HOST=localhost
DB_PORT=5432
DB_NAME=tienda_indumentaria
DB_USER=<usuario>
DB_PASSWORD=<contraseña>
```

Funciona igual con un cliente `pg` directo o con un ORM (Prisma/TypeORM) que
introspecte esta base ya creada — no depende de esa decisión.

## Notas de diseño

Ver [`DER.md`](../docs/diagramas/DER.md) para el diagrama, la explicación del modelo y las
decisiones de diseño. Solo una nota operativa que no es de diseño: las
contraseñas de `usuario` se guardan como hash; los valores del `seed.sql`
son placeholders que el backend debe reemplazar.
