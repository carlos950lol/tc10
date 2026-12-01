-- Run once before deploying the task-submission application changes.
ALTER TABLE tarea
    ADD COLUMN idAsignacion INT NULL AFTER nrcCurso,
    ADD COLUMN descripcion TEXT NULL AFTER tipo,
    ADD KEY idx_tarea_asignacion (idAsignacion),
    ADD CONSTRAINT fk_tarea_asignacion
        FOREIGN KEY (idAsignacion) REFERENCES asignacion_docente (idAsignacion)
        ON UPDATE CASCADE ON DELETE SET NULL;

-- Existing course-level tasks did not identify a year or section. Associate
-- each with an existing class offering and copy it to the other offerings.
UPDATE tarea t
INNER JOIN (
    SELECT nrcCurso, MIN(idAsignacion) AS idAsignacion
    FROM asignacion_docente
    WHERE estado = 'activa'
    GROUP BY nrcCurso
) ad ON ad.nrcCurso = t.nrcCurso
SET t.idAsignacion = ad.idAsignacion
WHERE t.idAsignacion IS NULL;

INSERT INTO tarea (titulo, nrcCurso, idAsignacion, fechaAsignacion, fechaEntrega, tipo, estado, color, descripcion)
SELECT t.titulo, t.nrcCurso, ad.idAsignacion, t.fechaAsignacion, t.fechaEntrega,
       t.tipo, t.estado, t.color, t.descripcion
FROM tarea t
INNER JOIN asignacion_docente origen ON origen.idAsignacion = t.idAsignacion
INNER JOIN asignacion_docente ad
    ON ad.nrcCurso = origen.nrcCurso
   AND ad.estado = 'activa'
   AND ad.idAsignacion <> origen.idAsignacion
WHERE t.idAsignacion IS NOT NULL;

CREATE TABLE entrega_tarea (
    idTarea INT NOT NULL,
    idAlumno INT NOT NULL,
    fechaEntregaReal DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (idTarea, idAlumno),
    KEY idx_entrega_tarea_alumno (idAlumno),
    CONSTRAINT fk_entrega_tarea_tarea FOREIGN KEY (idTarea)
        REFERENCES tarea (idTarea) ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_entrega_tarea_alumno FOREIGN KEY (idAlumno)
        REFERENCES alumno (idAlumno) ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB;
