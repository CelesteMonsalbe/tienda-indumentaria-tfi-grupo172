-- =========================================================
-- Sistema de gestión — Tienda de indumentaria
-- Esquema de base de datos (PostgreSQL 15+)
-- =========================================================

-- ---------- Tipos enumerados ----------
CREATE TYPE rol_usuario AS ENUM ('administrador', 'operativo');
CREATE TYPE tipo_movimiento AS ENUM ('ingreso', 'venta', 'reserva', 'liberacion', 'confirmacion_pedido', 'ajuste', 'falla');
-- Contador de stock de una variante: de cuál sale (o a cuál se suma) una cantidad.
CREATE TYPE origen_stock AS ENUM ('disponible', 'reservado', 'fallado');
CREATE TYPE estado_ajuste AS ENUM ('pendiente', 'resuelto');
CREATE TYPE estado_pedido AS ENUM ('pendiente', 'confirmado', 'listo_para_retirar', 'despachado', 'entregado', 'cancelado');
-- Cómo recibe el cliente su pedido: envío a domicilio o retiro en el local.
CREATE TYPE tipo_entrega AS ENUM ('envio', 'retiro');

-- ---------- Usuario ----------
CREATE TABLE usuario (
  id             SERIAL PRIMARY KEY,
  nombre         VARCHAR(100) NOT NULL,
  email          VARCHAR(150) NOT NULL UNIQUE,
  password_hash  VARCHAR(255) NOT NULL,
  rol            rol_usuario NOT NULL,
  creado_en      TIMESTAMP NOT NULL DEFAULT now()
);

-- ---------- Producto y Variante ----------
CREATE TABLE producto (
  id            SERIAL PRIMARY KEY,
  nombre        VARCHAR(150) NOT NULL,
  descripcion   TEXT,
  precio_venta  NUMERIC(10,2) NOT NULL CHECK (precio_venta >= 0),
  activo        BOOLEAN NOT NULL DEFAULT TRUE,   -- baja lógica: nunca se borra un producto con historial
  creado_en     TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE variante (
  id                   SERIAL PRIMARY KEY,
  producto_id          INTEGER NOT NULL REFERENCES producto(id),   -- sin CASCADE: no se borran productos con historial
  talle                VARCHAR(20) CHECK (talle <> ''),             -- NULL = producto sin talle (no se admite cadena vacía)
  color                VARCHAR(40) CHECK (color <> ''),             -- NULL = producto sin color
  cantidad_disponible  INTEGER NOT NULL DEFAULT 0 CHECK (cantidad_disponible >= 0),
  cantidad_reservada   INTEGER NOT NULL DEFAULT 0 CHECK (cantidad_reservada >= 0),
  cantidad_fallada     INTEGER NOT NULL DEFAULT 0 CHECK (cantidad_fallada >= 0),
  activo               BOOLEAN NOT NULL DEFAULT TRUE,               -- baja lógica
  -- NULLS NOT DISTINCT: dos NULL se consideran iguales, así que tampoco puede haber
  -- dos variantes "Negro" sin talle, ni dos variantes sin talle ni color, del mismo producto.
  UNIQUE NULLS NOT DISTINCT (producto_id, talle, color)
);

-- ---------- Cliente y Proveedor ----------
CREATE TABLE cliente (
  id               SERIAL PRIMARY KEY,
  nombre           VARCHAR(150) NOT NULL,
  cuit             VARCHAR(15),
  contacto         VARCHAR(150),
  direccion_envio  TEXT,
  creado_en        TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE proveedor (
  id        SERIAL PRIMARY KEY,
  nombre    VARCHAR(150) NOT NULL,
  contacto  VARCHAR(150)
);

-- ---------- Venta ----------
CREATE TABLE venta (
  id           SERIAL PRIMARY KEY,
  fecha        TIMESTAMP NOT NULL DEFAULT now(),
  cliente_id   INTEGER REFERENCES cliente(id),
  total        NUMERIC(10,2) NOT NULL CHECK (total >= 0),
  descuento    NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (descuento >= 0),
  usuario_id   INTEGER NOT NULL REFERENCES usuario(id)
);

CREATE TABLE venta_item (
  id                        SERIAL PRIMARY KEY,
  venta_id                  INTEGER NOT NULL REFERENCES venta(id) ON DELETE CASCADE,
  variante_id               INTEGER NOT NULL REFERENCES variante(id),
  cantidad                  INTEGER NOT NULL CHECK (cantidad > 0),
  precio_unitario_aplicado  NUMERIC(10,2) NOT NULL CHECK (precio_unitario_aplicado >= 0),
  -- De qué contador sale la unidad vendida (venta normal vs. oferta de stock fallado)
  origen                    origen_stock NOT NULL DEFAULT 'disponible' CHECK (origen IN ('disponible', 'fallado')),
  -- Costo de la unidad al momento de la venta (para el margen bruto).
  -- Obligatorio: no se vende mercadería cuyo costo todavía no fue cargado.
  costo_unitario_aplicado   NUMERIC(10,2) NOT NULL CHECK (costo_unitario_aplicado >= 0)
);

-- ---------- Pedido (mayorista) ----------
CREATE TABLE pedido (
  id                  SERIAL PRIMARY KEY,
  cliente_id          INTEGER NOT NULL REFERENCES cliente(id),
  fecha               TIMESTAMP NOT NULL DEFAULT now(),
  estado              estado_pedido NOT NULL DEFAULT 'pendiente',
  tipo_entrega        tipo_entrega NOT NULL,
  direccion_envio     TEXT,
  numero_seguimiento  VARCHAR(100),
  descuento           NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (descuento >= 0),
  -- Total, pagado y saldo NO se guardan: se calculan (ver vista v_pedido_totales).
  -- Un pedido con envío necesita dirección.
  CONSTRAINT chk_pedido_envio_con_direccion
    CHECK (tipo_entrega <> 'envio' OR (direccion_envio IS NOT NULL AND btrim(direccion_envio) <> '')),
  -- 'despachado' solo existe para envíos y 'listo_para_retirar' solo para retiros.
  CONSTRAINT chk_pedido_estado_segun_entrega
    CHECK ((estado <> 'despachado' OR tipo_entrega = 'envio')
      AND (estado <> 'listo_para_retirar' OR tipo_entrega = 'retiro'))
);

CREATE TABLE pedido_item (
  id                        SERIAL PRIMARY KEY,
  pedido_id                 INTEGER NOT NULL REFERENCES pedido(id) ON DELETE CASCADE,
  variante_id               INTEGER NOT NULL REFERENCES variante(id),
  cantidad                  INTEGER NOT NULL CHECK (cantidad > 0),
  precio_unitario_aplicado  NUMERIC(10,2) NOT NULL CHECK (precio_unitario_aplicado >= 0)
);

-- Pagos de un pedido (la seña es el primer pago parcial). Un pedido puede tener varios.
CREATE TABLE pago (
  id          SERIAL PRIMARY KEY,
  pedido_id   INTEGER NOT NULL REFERENCES pedido(id),
  monto       NUMERIC(10,2) NOT NULL CHECK (monto > 0),
  fecha       TIMESTAMP NOT NULL DEFAULT now(),
  usuario_id  INTEGER NOT NULL REFERENCES usuario(id)
);

-- Historia de estados de un pedido: quién lo cambió, cuándo y por qué.
CREATE TABLE historial_estado_pedido (
  id          SERIAL PRIMARY KEY,
  pedido_id   INTEGER NOT NULL REFERENCES pedido(id),
  estado      estado_pedido NOT NULL,
  fecha       TIMESTAMP NOT NULL DEFAULT now(),
  usuario_id  INTEGER NOT NULL REFERENCES usuario(id),
  motivo      TEXT
);

-- Total = suma de ítems - descuento; pagado = suma de pagos; saldo = total - pagado.
CREATE VIEW v_pedido_totales AS
SELECT
  p.id                                                     AS pedido_id,
  COALESCE(i.subtotal, 0) - p.descuento                    AS total,
  COALESCE(g.pagado, 0)                                    AS total_pagado,
  COALESCE(i.subtotal, 0) - p.descuento - COALESCE(g.pagado, 0) AS saldo
FROM pedido p
LEFT JOIN (SELECT pedido_id, SUM(cantidad * precio_unitario_aplicado) AS subtotal
            FROM pedido_item GROUP BY pedido_id) i ON i.pedido_id = p.id
LEFT JOIN (SELECT pedido_id, SUM(monto) AS pagado
            FROM pago GROUP BY pedido_id) g ON g.pedido_id = p.id;

-- ---------- Ingreso de mercadería ----------
CREATE TABLE ingreso (
  id            SERIAL PRIMARY KEY,
  proveedor_id  INTEGER NOT NULL REFERENCES proveedor(id),
  fecha         TIMESTAMP NOT NULL DEFAULT now(),
  usuario_id    INTEGER NOT NULL REFERENCES usuario(id)
);

CREATE TABLE ingreso_item (
  id                  SERIAL PRIMARY KEY,
  ingreso_id          INTEGER NOT NULL REFERENCES ingreso(id) ON DELETE CASCADE,
  variante_id         INTEGER NOT NULL REFERENCES variante(id),
  cantidad_recibida   INTEGER NOT NULL CHECK (cantidad_recibida >= 0),
  cantidad_fallada    INTEGER NOT NULL DEFAULT 0 CHECK (cantidad_fallada >= 0),
  -- NULL = ítem pendiente de costo: lo registra el perfil operativo (solo cantidades) y todavía NO suma stock.
  -- Cuando el administrador completa el precio, el backend, en una sola transacción, guarda el precio,
  -- suma el stock (disponible y fallado) y registra el movimiento 'ingreso'.
  precio_compra       NUMERIC(10,2) CHECK (precio_compra >= 0)
);

-- ---------- Movimiento de stock (trazabilidad) ----------
CREATE TABLE movimiento_stock (
  id               SERIAL PRIMARY KEY,
  variante_id      INTEGER NOT NULL REFERENCES variante(id),
  tipo             tipo_movimiento NOT NULL,
  cantidad         INTEGER NOT NULL,          -- siempre positiva, excepto en 'ajuste' (donde el signo indica sobrante/faltante)
  fecha            TIMESTAMP NOT NULL DEFAULT now(),
  motivo           TEXT,                       -- en 'ajuste' y 'falla': explica el caso (ej. descripción de la falla)
  estado           estado_ajuste,             -- solo aplica cuando tipo = 'ajuste'
  origen           origen_stock NOT NULL DEFAULT 'disponible', -- contador de stock principal afectado (en 'venta': de dónde sale la unidad)
  usuario_id       INTEGER NOT NULL REFERENCES usuario(id),
  referencia_tipo  VARCHAR(20),                -- 'venta' | 'pedido' | 'ingreso' (referencia informativa)
  referencia_id    INTEGER
);

-- ---------- Índices de apoyo ----------
CREATE INDEX idx_variante_producto     ON variante(producto_id);
CREATE INDEX idx_movimiento_variante   ON movimiento_stock(variante_id);
CREATE INDEX idx_venta_item_venta      ON venta_item(venta_id);
CREATE INDEX idx_pedido_item_pedido    ON pedido_item(pedido_id);
CREATE INDEX idx_ingreso_item_ingreso  ON ingreso_item(ingreso_id);
CREATE INDEX idx_pedido_cliente        ON pedido(cliente_id);
CREATE INDEX idx_venta_cliente         ON venta(cliente_id);
CREATE INDEX idx_pago_pedido           ON pago(pedido_id);
CREATE INDEX idx_historial_pedido      ON historial_estado_pedido(pedido_id);
