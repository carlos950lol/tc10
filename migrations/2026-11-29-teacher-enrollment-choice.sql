-- Non-destructive migration for existing installations. Run once before deploying
-- the application changes; it keeps existing enrollment/grade records intact.
ALTER TABLE matricula
    ADD COLUMN idAsignacion INT NULL AFTER nrcCurso;

UPDATE matricula m
INNER JOIN asignacion_docente ad
    ON ad.nrcCurso = m.nrcCurso
   AND ad.nivel = m.nivel
   AND ad.grado = m.grado
   AND ad.seccion = m.seccion
   AND ad.periodoAcademico = m.periodoAcademico
SET m.idAsignacion = ad.idAsignacion
WHERE m.idAsignacion IS NULL;

ALTER TABLE asignacion_docente
    DROP INDEX uq_asignacion_oferta,
    ADD UNIQUE KEY uq_asignacion_docente_oferta
        (idDocente, nrcCurso, nivel, grado, seccion, periodoAcademico);

ALTER TABLE matricula
    MODIFY COLUMN idAsignacion INT NOT NULL,
    ADD KEY idx_matricula_asignacion (idAsignacion),
    ADD CONSTRAINT fk_matricula_asignacion
        FOREIGN KEY (idAsignacion)
        REFERENCES asignacion_docente (idAsignacion)
        ON UPDATE CASCADE ON DELETE RESTRICT;

-- Make every active teacher available for their course across the existing
-- sections and active periods. Students still enroll only in their own section.
INSERT IGNORE INTO asignacion_docente
    (idDocente, nrcCurso, nivel, grado, seccion, periodoAcademico)
SELECT d.idDocente, d.nrcCurso, grupos.nivel, grupos.grado,
       grupos.seccion, periodos.periodoAcademico
FROM docente d
CROSS JOIN (
    SELECT nivel, grado, seccion
    FROM alumno
    GROUP BY nivel, grado, seccion
) grupos
INNER JOIN anio_academico periodos ON periodos.estado = 'activo'
WHERE d.estado = 'activo';
