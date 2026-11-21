# Revisión y preparación local — 2026-11-12

Documento histórico de preparación. A fecha del 2026-11-20, M01 está cerrado
en `5c0f161`, M02 y su refinamiento en `7cd0e28` y M03 en `1a7cd37`.
Los bloqueos y pasos de este documento corresponden a la preparación
del 2026-11-12. [Estado de continuidad](../context.md)

## Revisión inicial: documentación y bloqueos de M01

Leídos `architecture_and_requirements.md`, `context.md` y `roadmap.md` completos. No se encontraron contradicciones funcionales que impidan el catálogo inicial.

Hay un desajuste de aprobación: roadmap §11 exige SQLite y primera migración, mientras arquitectura §10 y contexto §5 mantienen las tecnologías como propuestas. Antes de programar, confirmar o ajustar la selección concreta presentada en `modules/M01.md`. No se ha aprobado por el mero hecho de preparar Git.

Los textos completos de R1–R14, guardado manual frente a eventos automáticos, medianoche, pausas, economía, IA y correo son pendientes reales, pero no bloquean M01 (arquitectura §14). El detalle del borrado de asignaturas se resuelve antes de M21, no al crear el catálogo.

Observaciones no bloqueantes:

- La estructura propuesta ubica los documentos en `docs/`, pero los originales están en la raíz. Se conservan allí y AGENTS.md señala las rutas reales.
- `context.md` y `roadmap.md` contienen encabezados y listas escapados y entidades `&#x20;`. Afectan a la presentación Markdown, no a su significado; no se ha reformateado el contenido histórico.
- La ficha original exige reiniciar el backend, pero describe como validación solo reabrir la conexión. La ficha propuesta añade una comprobación entre procesos para acreditar el criterio completo.
- El modelo lógico incluye campos semanales y muchas tablas futuras. No implica construirlos en M01; el documento ya indica crear solo lo necesario.

## Entorno comprobado

| Herramienta | Resultado observado |
|---|---|
| Git | 2.54.0.windows.1 |
| `python` | 3.12.9 |
| `py` por defecto | 3.14.5; también encuentra 3.12 |
| pip de `python` | 26.1.1 |
| SQLite de Python 3.12 | 3.45.3; conexión en memoria y `SELECT 1` correctos |
| Entornos virtuales | Importación de `venv` correcta; no se ha creado entorno |
| Node.js | v22.17.1; ejecución de JavaScript correcta |
| npm | 11.19.1 |

Estas verificaciones acreditan disponibilidad y ejecución básica, no compatibilidad de dependencias de aplicación, que aún no se han instalado. Usar un intérprete explícito al comenzar para evitar la diferencia entre `python` y `py`.

## Preparación realizada

- No existía repositorio Git en esta carpeta ni en sus ancestros; inicializado localmente con rama `main`.
- No había AGENTS.md en la carpeta ni en los ancestros comprobados; creado con las instrucciones vigentes y el protocolo de validación de entregas.
- Añadido `.gitignore` para datos personales, secretos, SQLite, entornos, dependencias y resultados generados; se conservan versionables migraciones, manifiestos y archivos de bloqueo.
- Preparada la ficha M01 como propuesta revisable, sin código funcional.
- Sin commits, remotos, publicación ni instalaciones de dependencias.

Verificación final: `git status --short --branch` confirma `main` sin
commits; `git remote -v` no devuelve remotos. Comprobados con
`git check-ignore --no-index` 17 casos que deben excluirse y 15 rutas
que deben poder versionarse, todos correctos. Los cuatro archivos
nuevos se leen correctamente como UTF-8. No se ejecutaron pruebas
de aplicación porque todavía no existe implementación.

## Aprobación posterior — 2026-11-12

El usuario valida la preparación y autoriza exclusivamente M01 con Python
3.12, FastAPI, SQLite, SQLAlchemy, Alembic y pytest. El resto sigue como P.
El registro anterior describe la revisión inicial, no el estado posterior.

Antes de implementar se corrige el formato Markdown sin cambiar requisitos,
se identifican los resúmenes R1–R14 como H (R6 eliminado) y se armoniza
la persistencia mediante dos procesos distintos. Los materiales personales
permanecen en `data/`, excluida de Git; no se bloquean extensiones como PDF.

Con identidad Git ya configurada, se creó el commit local `c9e31e3`
antes de añadir código, sin remotos ni publicación. El commit conserva
la preparación aprobada, el formato corregido y la ficha autorizada.

Después se implementó y comprobó exclusivamente M01: 26 pruebas correctas,
`pip check` correcto y comprobación de los comandos PowerShell sobre datos
temporales. Evidencia y limitaciones en `modules/M01.md` y `../context.md`.
Siguiente paso: revisión y validación del usuario. La entrega aún no está
validada; M02 y los módulos posteriores no están iniciados.
