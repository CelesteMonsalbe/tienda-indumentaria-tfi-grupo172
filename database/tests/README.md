# Tests de la base de datos

Tests automáticos contra PostgreSQL, con Jest. Verifican las reglas del modelo
(unicidad de variantes, bajas lógicas, pagos, totales de pedido) y el patrón de
descuento atómico de stock que se le pide al backend.

Los tests de la API (venta, reserva, liberación, permisos) se agregan cuando
existan los endpoints.

## Cómo correrlos

Requiere Node 18+ y PostgreSQL 15+ corriendo. Desde `database/tests` (PowerShell):

```powershell
npm install
$env:PGPASSWORD = "tu_contraseña_de_postgres"
npm test
```

Por defecto se conecta a `localhost:5432` con el usuario `postgres`. Se puede
cambiar con las variables `PGUSER`, `PGHOST` y `PGPORT`.

## Qué hacen con tu base

- Crean (y recrean en cada corrida) una base aparte: `tienda_indumentaria_test`,
  a partir de `../schema.sql`.
- **Nunca tocan `tienda_indumentaria`** (la base de desarrollo).
- Antes de cada test vacían las tablas y recargan `../seed.sql`, por lo que
  cada test parte de los mismos datos.

## Archivos

| Archivo | Contenido |
|---|---|
| `src/schema.test.ts` | Unicidad de variantes, bajas lógicas, stock sin negativos, origen de venta, pagos, costo pendiente, venta sin costo |
| `src/pedido-totales.test.ts` | Total, pagado y saldo de un pedido (vista `v_pedido_totales`) |
| `src/stock-atomico.test.ts` | Concurrencia sobre la última unidad y operaciones todo o nada |
| `src/helpers.ts` | Conexión y reseteo de la base de test |
| `globalSetup.js` | Recrea la base de test una vez antes de todas las corridas |
| `src/ingreso-pendiente.test.ts` | El ítem sin precio no suma stock; al completar el precio se suma una sola vez y todo o nada |
| `src/cancelacion-pedido.test.ts` | Cancelar libera el stock reservado, conserva la seña y no se puede repetir ni hacer sobre pedidos despachados o pagados |
| `src/entrega-pedido.test.ts` | Envío exige dirección; `despachado` solo con envío y `listo_para_retirar` solo con retiro |
