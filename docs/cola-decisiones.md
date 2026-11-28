# Cola de decisiones

Esta cola contiene reglas clave del flujo de estudio que requieren una respuesta del usuario.
En `Bloquea`, indica IDs o tramos separados por comas (`M09, M11–M12`), o `todos` si afecta a la tanda completa.
Usa `pendiente` mientras bloquee y `resuelta` tras registrar la respuesta o reclasificar una consulta antigua como técnica en [decisions.md](decisions.md).

| ID | Pregunta | Recomendación | Bloquea | Estado |
|---|---|---|---|---|
| D-M10-identidad-ejercicio | Cuando un ejercicio de un tema se abre desde un examen, ¿debe compartir el mismo borrador, respuesta confirmada, cronómetro y progreso que en el tema, o debe tener un estado propio en cada examen? | El examen enlaza sus ejercicios en orden. Cada ejercicio conserva un solo estado, visible desde el tema y desde cualquier examen que lo incluya. | M10, M11–M12, M17, M29 | resuelta |
| D-M09-permisos-materiales | ¿Cómo debe proteger M09 las copias locales si la carpeta de materiales hereda permisos de lectura para otras cuentas de Windows? | Crear las copias nuevas con acceso restringido desde su creación y rechazar la carga si el destino no permite garantizarlo. Conservar intactos los permisos de las carpetas y copias existentes. | M09 | resuelta |
| D-M09-acceso-integridad-materiales | ¿Qué protección debe exigir M09 para descargar adjuntos cuando otra cuenta puede acceder al puerto local o modificar entradas del directorio de materiales? | Restringir la descarga a la sesión local autorizada y verificar la integridad de la copia antes de entregarla. Usar una huella del original guardada con sus metadatos. Para copias sin una huella fiable, dejar la descarga pendiente de verificación. Conservar los permisos de carpetas y copias existentes. | M09 | resuelta |
