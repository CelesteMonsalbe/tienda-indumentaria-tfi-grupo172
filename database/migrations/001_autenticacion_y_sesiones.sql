-- Para una base creada con el esquema anterior a esta migración.
-- Ejecutar con psql -v ON_ERROR_STOP=1; no aplicar sobre el schema.sql actual.
BEGIN;

-- Evita escrituras concurrentes entre la detección y la creación del índice.
LOCK TABLE usuario IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM usuario GROUP BY lower(email) HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Existen correos duplicados sin distinguir mayúsculas; resolverlos antes de migrar';
  END IF;
END;
$$;

ALTER TABLE usuario ADD COLUMN activo BOOLEAN NOT NULL DEFAULT TRUE;
CREATE UNIQUE INDEX usuario_email_lower_uidx ON usuario (lower(email));

CREATE TABLE sesion (
  id           UUID PRIMARY KEY,
  usuario_id   INTEGER NOT NULL REFERENCES usuario(id),
  creado_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
  expira_en    TIMESTAMPTZ NOT NULL,
  revocado_en  TIMESTAMPTZ,
  CONSTRAINT sesion_expiracion_posterior CHECK (expira_en > creado_en),
  CONSTRAINT sesion_revocacion_posterior CHECK (revocado_en IS NULL OR revocado_en >= creado_en)
);

CREATE INDEX sesion_usuario_idx ON sesion (usuario_id);
CREATE INDEX sesion_expira_idx ON sesion (expira_en);
CREATE INDEX sesion_revocado_idx ON sesion (revocado_en) WHERE revocado_en IS NOT NULL;

COMMIT;
