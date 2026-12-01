-- Apply once to databases created before these fields were added to sistema_academico.sql.
ALTER TABLE apoderado
    DROP INDEX uq_apoderado_dni,
    ADD KEY idx_apoderado_dni (dni);

ALTER TABLE docente
    ADD COLUMN dni VARCHAR(15) NULL AFTER apellido,
    ADD UNIQUE KEY uq_docente_dni (dni);

ALTER TABLE usuario
    ADD COLUMN dni VARCHAR(15) NULL AFTER idDocente,
    ADD COLUMN telefono VARCHAR(20) NULL AFTER dni,
    ADD UNIQUE KEY uq_usuario_dni (dni);

ALTER TABLE reclamo
    ADD COLUMN tipo VARCHAR(30) NOT NULL DEFAULT 'academico' AFTER motivo;
