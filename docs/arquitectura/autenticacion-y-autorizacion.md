# Autenticación, autorización y usuarios

## Requisitos originalmente documentados

El sistema contempla inicio de sesión, dos perfiles (`administrador` y
`operativo`) y control de acceso en el backend. La administración de usuarios
y roles es exclusiva del administrador. Las restricciones por operación están
en la [matriz de permisos](../entregas/segunda_entrega/escenario-y-permisos.md#matriz-de-permisos).
Las contraseñas se almacenan como hash, según el [README de base de datos](../../database/README.md).

## Decisiones adoptadas durante el desarrollo

Estas decisiones complementan los requisitos originales y están implementadas
en el backend, salvo las limitaciones y pendientes indicados más abajo.

- Autenticación con JWT transportado en cookies `HttpOnly`, con atributos
  apropiados para el entorno y HTTPS en despliegue. Las sesiones duran 30 minutos
  por defecto, configurables, y no se renuevan automáticamente en la versión inicial.
- `sesion` mantiene un UUID por sesión y permite revocación persistente; el JWT
  identifica la sesión y el backend debe comprobar que existe, no está revocada,
  no venció y pertenece a un usuario activo. No se guardan JWT completos,
  contraseñas ni otros secretos en esa tabla.
- Contraseñas de al menos 15 caracteres, almacenadas con Argon2id. Nunca se
  devuelven contraseñas ni hashes. Los hashes ficticios del seed no permiten login.
- Protección CSRF para solicitudes autenticadas por cookie y limitación de
  intentos (rate limiting), especialmente en login.
- Autorización RBAC por los roles existentes. Cada operación protegida se valida
  en el backend y el rol vigente debe comprobarse al autorizar.
- El correo se normaliza a minúsculas al crear o modificar usuarios y para las
  búsquedas. El índice único de base usa `lower(email)`; la migración preserva
  valores existentes y rechaza duplicados antes de crear el índice. Alinear la
  normalización con PostgreSQL y su intercalación.
- Gestión administrativa de usuarios, con activación y desactivación sin
  eliminación física; cambio de contraseña propia y restablecimiento por administrador.
- Cambios de contraseña o rol y desactivación revocan las sesiones afectadas en
  la misma transacción que el cambio. El backend coordina las operaciones
  concurrentes de creación y revocación de sesiones.
- No se puede desactivar ni quitar el rol al último administrador activo. La
  implementación serializa estas operaciones mediante un bloqueo
  transaccional común y comprueba la condición dentro de la transacción; contar
  administradores sin coordinar operaciones concurrentes no es suficiente.
- El MVP no incluye registro público, MFA, recuperación por correo ni roles
  personalizados.

El UUID de sesión debe generarse con un generador criptográficamente seguro en
el backend. Las restricciones temporales de la base exigen expiración posterior
a creación y revocación no anterior a creación; se admite revocar una sesión ya
expirada. El uso, limpieza y plazo de retención de sesiones expiradas o revocadas
quedan pendientes de definición. La gestión y validación de sesiones está implementada.

## Configuración y diseño técnico

- La configuración exige `JWT_SECRET` codificado como base64url canónico sin
  relleno, que represente al menos 32 bytes. Debe generarse con un generador
  criptográfico seguro; comprobar longitud y formato no demuestra entropía.
  La implementación lo decodifica a bytes para firmar y verificar, sin
  valores predeterminados ni registro del secreto.
- `JWT_EXPIRES_IN_MINUTES` es entero entre 1 y 60, por defecto 30;
  `JWT_ISSUER` y `JWT_AUDIENCE` son obligatorios, sin espacios y hasta 255
  caracteres. La expiración del JWT y de la sesión están alineadas.
- Para JWT usar únicamente HS256, verificar explícitamente algoritmo, firma,
  emisor, audiencia y expiración, y rechazar tokens sin los datos obligatorios.
  Nunca devolver ni registrar el token, hashes o secretos en cuerpo o logs.
- La cookie de sesión será `HttpOnly`, `SameSite=Lax` y `Secure` obligatorio
  en producción, con vida útil acotada a la sesión. El diseño presupone frontend
  y backend del mismo sitio; distinto origen puede requerir CORS con credenciales.
  La infraestructura ya permite credenciales solo para orígenes explícitos.
- Implementar CSRF verificando estrictamente `Origin` contra la lista permitida
  en toda operación que modifique estado, incluidos login y logout; rechazar
  orígenes ausentes, `null` y no autorizados. CORS no sustituye esta validación.
- Aplicar rate limiting específico al login. El limitador en memoria es local a
  cada instancia y se reinicia al reiniciar el proceso: con múltiples instancias
  se requiere almacenamiento compartido y configuración de proxy confiable.
- Usar Argon2id con al menos 19 MiB de memoria, 2 iteraciones y paralelismo 1,
  verificando tiempos y consumo en el entorno de despliegue.

La utilidad de contraseñas usa Argon2id y la política de 15 a 128 puntos de
código Unicode sin normalizar ni recortar.

## Implementación actual

Los contratos de login, logout, me y cambio de contraseña se describen en el
[README del backend](../../backend/README.md#api-de-autenticación). Login
verifica credenciales, bloquea la fila de usuario y crea la sesión en una sola
transacción. La firma usa HS256, emisor y audiencia configurados, y el vencimiento
del JWT coincide con `sesion.expira_en`. El middleware verifica token y sesión,
consulta el rol vigente y rechaza usuarios inactivos. Logout revoca por UUID y
usuario. Cambiar contraseña bloquea usuario y después sesión; una consulta
posterior comprueba revocación y vencimiento con `clock_timestamp()`. Ese es el
punto de autorización de la sesión: si logout confirmó antes, se rechaza con 401;
si el cambio lo alcanza primero y las credenciales son válidas, puede completar
la transacción aunque la sesión venza después. Actualiza el hash y revoca todas
las sesiones atómicamente; logout posterior conserva su carácter idempotente.

Los cambios de contraseña, rol o estado toman el mismo bloqueo
de fila antes de modificar el usuario y revocan sesiones en la misma transacción;
sin esa coordinación persisten carreras con login. Para proteger al último
administrador activo se necesita además un bloqueo común entre administradores.
Origin estricto se aplica a login, logout y cambio de contraseña. El limitador
en memoria de login y las precauciones de proxy se describen en el README.
El middleware `authorizeRoles` recibe uno o varios roles permitidos y debe
ubicarse después de `authenticate`. Una solicitud sin identidad recibe 401;
un rol no permitido o desconocido, una lista vacía o una política con roles
inválidos reciben 403. El rol proviene de la consulta vigente de autenticación,
no del JWT. Las rutas de administración deben aplicar explícitamente autenticación y autorización según la matriz de
permisos, incluida la protección de campos sensibles.

En login se verifica un hash ficticio cuando el usuario no existe o su hash no
tiene una estructura Argon2id compatible. Los errores internos del motor al
verificar un hash reconocible se propagan como error genérico del servidor.
Esto reduce diferencias evidentes, pero no garantiza tiempos idénticos.

## Administración de usuarios: contratos e infraestructura

Los seis endpoints están implementados y montados. Todos son exclusivos de
administrador; los métodos de escritura requieren Origin autorizado
y revalidación transaccional de actor y sesión. Las respuestas llevan
`Cache-Control: no-store` y excluyen contraseñas, hashes y tokens.

| Endpoint | Entrada prevista | Éxito previsto |
|---|---|---|
| GET /api/users | query `page`, `limit`, `rol`, `activo` | 200 `{data, pagination: {page, limit, total, totalPages}}` |
| GET /api/users/:id | ID positivo dentro de INTEGER | 200 `{user}` |
| POST /api/users | `{nombre, email, rol, password}` | 201 `{user}`; activo por defecto |
| PATCH /api/users/:id | al menos uno de `{nombre, email, rol}` | 200 `{user}` |
| PATCH /api/users/:id/status | `{activo: boolean}` | 200 `{user}` |
| PATCH /api/users/:id/password | `{newPassword}` | 204 sin cuerpo |

El DTO público contiene `id`, `nombre`, `email`, `rol`, `activo` y `creado_en`.
`creado_en` se representa como texto de fecha y hora local de PostgreSQL sin
zona ni sufijo `Z`; las consultas futuras deben obtener texto explícitamente,
sin convertir por el parser de fecha de `pg`. La lista usa página 1, límite 20,
máximo 100 y orden por ID; recuento y filas se obtienen de la misma instantánea.
Los filtros opcionales `rol` y `activo` son exactos. La consulta rechaza páginas
cuyo desplazamiento exceda INTEGER. Los contratos rechazan campos desconocidos.
Nombre se recorta en extremos, conserva espacios interiores y admite hasta 100
puntos de código; correo es ASCII, recortado, en minúsculas y hasta 150 caracteres.
La restricción ASCII se aplica a escrituras nuevas, sin cambiar el login ni los
correos existentes. Se reutiliza la política de contraseñas existente.

Errores previstos: 400 entrada inválida; 401 sesión inválida; 403 rol insuficiente,
Origin inválido o restablecimiento administrativo de la propia contraseña; 404
usuario inexistente; 409 correo duplicado o último administrador; 500 error interno.
Se admite autodesactivación o cambio de rol propio solo si queda otro administrador
activo. Las escrituras sin cambios devuelven 200 sin revocación. El restablecimiento
de contraseña ajena admite reutilización y revoca sesiones siempre. La contraseña
inicial la establece el administrador y se comunica por canal seguro; no se exige
cambio inicial. No hay borrado físico ni tabla de auditoría en esta etapa.

### Protocolo transaccional

La lista usa una única sentencia SQL para recuento y página, con `LEFT JOIN LATERAL`
para conservar el total cuando la página está vacía. `creado_en` se obtiene con
`to_char` en formato `YYYY-MM-DDTHH:mm:ss.ffffff`, sin zona horaria. El alta calcula
Argon2id antes de abrir la transacción, y dentro de ella revalida al actor antes de
insertar. Las colisiones de los dos índices únicos de correo se traducen a 409.
La suite aislada prueba comportamientos en PostgreSQL real con un rol limitado;
los dobles no verifican sintaxis SQL, aislamiento ni concurrencia.

`AdminTransactionRepository.write` usa una conexión y `BEGIN ISOLATION LEVEL READ
COMMITTED`. Primero adquiere `pg_advisory_xact_lock(172, 1)`, clave reservada para
escrituras administrativas; después bloquea actor y objetivo, sin duplicados, en
orden ascendente de ID. Revalida actor activo y rol, bloquea su sesión y en una
sentencia posterior verifica que no esté revocada ni vencida usando
`clock_timestamp()` después de cualquier espera. La operación recibe la misma
conexión y puede contar administradores activos después del advisory lock.
Commit o rollback liberan el bloqueo; no hay reintentos automáticos.

El servicio comprueba el último administrador activo y realiza las actualizaciones
y revocaciones dentro del callback. El coordinador no impone por sí solo la regla
ni los códigos de cada endpoint. Todo escritor de
rol o estado debe seguir el mismo protocolo, también procesos externos. Login y
cambio propio bloquean usuario antes de sesiones; logout solo bloquea sesión y
no espera bloqueo de usuario. Los futuros cambios administrativos deben mantener
ese orden. Los permisos documentados cubren las columnas usadas, condicionado a
que el rol pueda ejecutar la función advisory. Las pruebas de integración cubren
intercalaciones seleccionadas en una base aislada con permisos equivalentes;
no demuestran la ausencia de todas las carreras ni deadlocks posibles.

## Validación del módulo

La validación de cierre registró 133 pruebas unitarias y 21 de integración
aprobadas, además de las pruebas funcionales manuales y del bootstrap. La
concurrencia entre logout y cambio de contraseña se verificó con PostgreSQL real
y se confirmó la limpieza posterior de la base aislada. Typecheck y build
finalizaron correctamente y `npm audit` no informó vulnerabilidades. Estos
resultados corresponden al estado validado y no garantizan el comportamiento de
futuras modificaciones.

## Inicialización del primer administrador

En una instalación nueva con `usuario` completamente vacía se utiliza el CLI
interactivo `npm run init:admin` desde `backend/`, después de aplicar el esquema,
conceder permisos y configurar el entorno. No ejecutar el seed en este flujo.
El CLI valida nombre, correo y contraseña con las reglas existentes, calcula
Argon2id antes de bloquear, y crea un administrador activo sin sesión ni JWT.
Si existe cualquier usuario rechaza la operación; no recupera cuentas. Para los
usuarios del seed ya existentes se utiliza `init:seed-user`, que solo reemplaza
el marcador de contraseña y no crea usuarios.

La comprobación y la inserción se realizan bajo el advisory lock transaccional
`(172, 1)` y READ COMMITTED. El protocolo serializa procesos cooperantes, pero
no bloquea inserciones externas que no adquieran esa clave. El acceso SQL de
escritura debe restringirse durante la inicialización. No se agregan privilegios.