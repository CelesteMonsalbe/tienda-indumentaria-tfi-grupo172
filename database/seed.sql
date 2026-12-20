-- =========================================================
-- Datos de prueba — cubren el recorrido vertical
-- (login → producto → variantes → ingreso → venta → movimiento)
-- y el escenario de reserva/pedido mayorista.
-- =========================================================

-- Usuarios (password_hash es un placeholder; el backend genera el hash real)
INSERT INTO usuario (nombre, email, password_hash, rol) VALUES
  ('Dueño', 'admin@tienda.com', 'reemplazar_por_hash_real', 'administrador'),
  ('Vendedora 1', 'vendedora1@tienda.com', 'reemplazar_por_hash_real', 'operativo');

-- Proveedor
INSERT INTO proveedor (nombre, contacto) VALUES
  ('Textil Flores SRL', '011-4444-5555');

-- Productos
INSERT INTO producto (nombre, descripcion, precio_venta) VALUES
  ('Remera básica algodón', 'Remera lisa de algodón peinado', 8500.00),
  ('Pantalón engomado tiro alto', 'Pantalón engomado, tiro alto, elastizado', 15000.00);

-- Variantes (talle/color)
INSERT INTO variante (producto_id, talle, color, cantidad_disponible) VALUES
  (1, 'S', 'Negro', 5),
  (1, 'M', 'Negro', 8),
  (1, 'M', 'Blanco', 3),
  (2, '38', 'Negro', 0),
  (2, '40', 'Negro', 6);

-- Ingreso de mercadería (variantes 1 y 2) + movimientos de ingreso
INSERT INTO ingreso (proveedor_id, usuario_id) VALUES (1, 1);

INSERT INTO ingreso_item (ingreso_id, variante_id, cantidad_recibida, cantidad_fallada, precio_compra) VALUES
  (1, 1, 5, 0, 4200.00),
  (1, 2, 8, 0, 4200.00);

INSERT INTO movimiento_stock (variante_id, tipo, cantidad, usuario_id, referencia_tipo, referencia_id) VALUES
  (1, 'ingreso', 5, 1, 'ingreso', 1),
  (2, 'ingreso', 8, 1, 'ingreso', 1);

-- Ingreso registrado por una vendedora, pendiente de costo (precio_compra NULL): variante 4 (pantalón 38 negro).
-- Mientras no tenga precio NO suma stock ni genera movimiento: la variante 4 sigue en 0 y no se puede vender.
-- Cuando el administrador cargue el precio, recién ahí se suman las 4 unidades y se registra el movimiento 'ingreso'.
INSERT INTO ingreso (proveedor_id, usuario_id) VALUES (1, 2);

INSERT INTO ingreso_item (ingreso_id, variante_id, cantidad_recibida, cantidad_fallada, precio_compra) VALUES
  (2, 4, 4, 0, NULL);

-- Venta minorista de ejemplo (variante 1: talle S negro)
INSERT INTO venta (cliente_id, total, descuento, usuario_id) VALUES
  (NULL, 8500.00, 0, 2);

INSERT INTO venta_item (venta_id, variante_id, cantidad, precio_unitario_aplicado, costo_unitario_aplicado) VALUES
  (1, 1, 1, 8500.00, 4200.00);

UPDATE variante SET cantidad_disponible = cantidad_disponible - 1 WHERE id = 1;

INSERT INTO movimiento_stock (variante_id, tipo, cantidad, usuario_id, referencia_tipo, referencia_id) VALUES
  (1, 'venta', 1, 2, 'venta', 1);

-- Cliente + pedido pendiente (variante 3: talle M blanco), reserva de 3 unidades
INSERT INTO cliente (nombre, cuit, contacto, direccion_envio) VALUES
  ('Boutique Rosario', '30-12345678-9', '341-555-1234', 'San Martín 1234, Rosario');

-- Cliente + pedido con envío, confirmado con seña (variante 3: talle M blanco), reserva de 3 unidades
INSERT INTO pedido (cliente_id, estado, tipo_entrega, direccion_envio, descuento) VALUES
  (1, 'confirmado', 'envio', 'San Martín 1234, Rosario', 0);

INSERT INTO pedido_item (pedido_id, variante_id, cantidad, precio_unitario_aplicado) VALUES
  (1, 3, 3, 8500.00);

UPDATE variante
  SET cantidad_disponible = cantidad_disponible - 3, cantidad_reservada = cantidad_reservada + 3
  WHERE id = 3;

INSERT INTO movimiento_stock (variante_id, tipo, cantidad, usuario_id, referencia_tipo, referencia_id) VALUES
  (3, 'reserva', 3, 1, 'pedido', 1);

-- Seña del pedido (primer pago parcial): total 3 x 8500 = 25500; pagado 5000; saldo 20500 (se calcula en v_pedido_totales)
INSERT INTO pago (pedido_id, monto, usuario_id) VALUES
  (1, 5000.00, 1);

-- Historia de estados del pedido: se crea pendiente y pasa a confirmado al recibir la seña
INSERT INTO historial_estado_pedido (pedido_id, estado, usuario_id, motivo) VALUES
  (1, 'pendiente', 1, 'Pedido creado'),
  (1, 'confirmado', 1, 'Seña recibida');
