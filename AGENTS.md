# DuoStudy — Instrucciones de trabajo

## Autoridad y contexto

- Leer `architecture_and_requirements.md`, `context.md` y `roadmap.md` antes de trabajar. Actualmente están en la raíz; no asumir que ya se trasladaron a `docs/`.
- Las instrucciones más recientes del usuario prevalecen. Conservar las instrucciones existentes al actualizar este archivo.
- Respetar los estados C (confirmado), H (histórico congelado), P (propuesta) y D (pendiente). No convertir propuestas en decisiones aprobadas ni inventar los textos originales de R1–R14. R6 está eliminado.
- El agente lleva el desarrollo y las comprobaciones. El usuario decide sobre producto y alcance. Resolver y documentar las decisiones técnicas rutinarias dentro del alcance autorizado.
- M01 está cerrado en `5c0f161`, M02 y su refinamiento en `7cd0e28` y M03 en `1a7cd37`. M04–M08 están aceptados por delegación, con M08 limitado a completar y autoevaluar un ejercicio. Consultar el estado en `context.md`.
- Stack aprobado para M01–M03: Python 3.12, FastAPI, SQLite, SQLAlchemy, Alembic y pytest para backend; React, TypeScript y Vite para frontend de M02/M03. Las demás tecnologías conservan su estado P.
- Historial de autorizaciones (las restricciones previas se leen en su fecha, no como estado vigente): Encargo inicial: preparar sin implementar ni publicar. Actualización autorizada el 2026-11-12: preparación aprobada e implementación exclusiva de M01 con Python 3.12, FastAPI, SQLite, SQLAlchemy, Alembic y pytest. El resto de tecnologías conserva su estado P. La restricción inicial de no avanzar a M02 quedó sustituida por la autorización posterior: M01 aceptado y cerrado en `5c0f161`; M02 autorizado con React, TypeScript y Vite, retomado el 2026-11-15. Implementar solo pantalla de listado/creación/selección, estados y validación. No publicar, avanzar a M03 ni hacer commit de M02 hasta su aceptación.

## Continuar en Codex Cloud

- En una tarea nueva de Cloud con el árbol limpio, ejecuta primero git fetch origin main y actualiza con git merge --ff-only FETCH_HEAD. Si estás retomando una tarea con trabajo propio, conserva sus cambios y comprueba su base antes de integrar main.
- Para «continúa con la siguiente tarea de DuoStudy», empieza en [context.md](context.md#próxima-acción). Contrasta el punto de control con la ficha, las revisiones, Git y el estado en [docs/runs/](docs/runs/). La autorización sigue en [docs/tanda.md](docs/tanda.md).
- Usa el [flujo de Cloud](docs/codex-cloud.md) y ejecuta desde la raíz el setup cuando falten dependencias y después las comprobaciones. Para cambios de interfaz, verifica también los criterios en un navegador con datos sintéticos.
- Trabaja desde main actualizada. Al entregar, registra en el mismo cambio qué pasó, qué queda pendiente, el candidato comprobado y el siguiente paso. Para el trabajo desde Cloud, presenta una rama y una pull request privada para revisión del usuario. Mantén el cierre del módulo sujeto a su evidencia y al procedimiento de revisión. La automatización de Windows sigue su flujo local.
- Usa Sol para las tareas de DuoStudy. Los registros de cuota, el panel interactivo y el diario de reanudación del ejecutor pertenecen a la sesión de Windows. En Cloud continúa el módulo desde el punto de control versionado.

## Entregas por micro-módulos

- Antes de programar, preparar o revisar `docs/modules/Mxx.md`: resultado, requisitos, archivos previstos, aceptación, pruebas, decisiones y exclusiones.
- Implementar solo el módulo autorizado. No crear por anticipado todos los módulos, tablas ni infraestructura del diseño.
- Ejecutar comprobaciones proporcionadas al riesgo. Para M01, comprobar API, persistencia tras reinicio, perfil local único e integridad ante entradas inválidas con una base temporal.
- Distinguir comprobaciones ejecutadas de pruebas previstas y las funciones implementadas de las diseñadas. La aceptación delegada exige verificar todos los criterios con evidencia reproducible y resolver las regresiones detectadas. Si falta comprobar algún criterio, registrar la entrega como pendiente y avanzar en las tareas independientes autorizadas.
- Tras cada bloque útil, actualizar el punto de control con entregas aceptadas, cambios, comprobaciones, preguntas abiertas y próxima acción. Al entregar, actualizar ficha, `context.md` y `roadmap.md` con resultado observable, evidencia, limitaciones, decisiones y siguiente paso. En tandas automáticas, aplicar las actualizaciones de docs/fases/. Tras la aceptación, continuar con el trabajo que el usuario haya autorizado expresamente.
- Comunicar en español con resúmenes breves y comandos reproducibles.
- En los informes, cita commits y versiones como «Mxx» o «Mxx: asunto». Usa el hash solo entre paréntesis si hace falta.

## Límites de arquitectura y producto

- Alcance de M01 cerrado: un perfil local y creación/consulta de asignaturas mediante API, persistentes tras reiniciar. M01 no incluía frontend, cuentas públicas, IA, temporizador, rachas, tienda ni correo. M02 añade exclusivamente la pantalla de asignaturas autorizada. M03 añade creación/consulta de temas por asignatura y navegación de vuelta, sin ejercicios.
- Backend como responsable de reglas y persistencia; no duplicar el motor de rachas en frontend ni en el servicio de correo.
- El estudio debe poder funcionar sin IA. No asumir que una suscripción ChatGPT incluye API gratuita o acceso programático a la sesión.
- Mantener la distinción entre borrador y progreso confirmado; resolver R4 antes de implementar el guardado del estudio.
- No resolver anticipadamente las reglas pendientes de rachas, economía, borrado o notificaciones. Consultar los pendientes antes del módulo afectado.

## Entorno, datos y Git

- Entorno actual: Windows y PowerShell. Comprobar herramientas antes de instalar o cambiar versiones; no modificar instalaciones globales sin necesidad.
- `python` y `py` seleccionan versiones distintas en este equipo. Para M01 crear el entorno con `py -3.12 -m venv backend/.venv` y usar después explícitamente su intérprete.
- Versionar código, migraciones, manifiestos, archivos de bloqueo de dependencias y ejemplos de configuración sin secretos.
- Excluir de Git entornos, dependencias descargadas, compilaciones, bases SQLite y auxiliares, materiales personales, exportaciones, credenciales y configuración privada.
- Las pruebas usarán datos sintéticos y directorios temporales; no sustituir ni borrar datos personales para comprobar funcionalidades.
- En M01 se acordó guardar la base viva por defecto en `%LOCALAPPDATA%/DuoStudy`, con ruta configurable para pruebas. Mantener los materiales personales en `data/`, excluida de Git, sin excluir indiscriminadamente extensiones como PDF. Las comprobaciones solo crean datos temporales; no mover materiales personales.
- Para las pruebas de tanda, ejecuta desde backend `& .\.venv\Scripts\python.exe -m pytest -q -s`. Desde frontend, ejecuta `npm run build`.
- Hacer commits y publicar solo con autorización expresa. Conservar los cambios del usuario, incluidos los que estén en el índice. No configurar remotos ni hacer push por iniciativa propia. Evitar operaciones destructivas de Git.

## Cierre de M02

M02 y su refinamiento visual aceptados expresamente el 2026-11-15. Las
restricciones previas de aceptación pendiente quedan cumplidas; se autoriza
el commit exclusivo de esta entrega y su documentación.

## Autorización de M03 — 2026-11-15 (histórico)

M02 cerrado en `7cd0e28`. El usuario autoriza exclusivamente M03: apertura de
asignatura, creación/consulta de sus temas, navegación de vuelta, estados y
validación. Añadir solo modelo/migración/API necesarios con el stack existente.
Probar separación y persistencia con datos temporales, navegador y backend.
No implementar ejercicios/M04, edición/borrado, IA, rachas o recompensas.
No publicar ni crear commit de M03 hasta su aceptación funcional.

Durante el mantenimiento documental del 2026-11-15, M03 seguía pendiente de
aceptación funcional. Aquel encargo se limitó a preparar su validación.

## Aceptación delegada — 2026-11-20

El usuario delega en Codex la aceptación de M03 y de los módulos cuya
implementación autorice expresamente. M03 quedó aceptado por delegación tras
verificar el recorrido funcional y las comprobaciones técnicas.
[Guía de aceptación](docs/acceptance/M03.md) · [Evidencia de M03](docs/evidence/M03.md)

## Autorización de M04 y M05 — 2026-11-20 (histórico)

El usuario autorizó el commit local exclusivo de M03 (realizado en
`1a7cd37`) y la implementación de M04 y M05 según sus fichas y el roadmap.
M04 debe aceptarse antes de implementar M05. La delegación para aceptar
ambos se conserva. Ante una duda de producto, aislar el trabajo afectado
y continuar los frentes autorizados. M06 queda pendiente de resolver R4
y recibir autorización. Los commits de M04/M05 y la publicación no están
autorizados.

## Decisión de R4 y autorización de M06 — 2026-11-21

Conservar automáticamente el último borrador disponible por ejercicio y
recuperarlo tras recargar, cerrar normalmente o sufrir un fallo. Identificarlo
como borrador. Solo **Guardar** confirma la respuesta y reemplaza la anterior.
M06 reutiliza el stack existente. La aceptación delegada exige comprobar
A confirmada y B como borrador tras los tres escenarios de cierre y B
confirmada tras otro reinicio después de pulsar Guardar.
D11 se conserva pendiente para los módulos con eventos automáticos.
Los módulos posteriores, el commit de M04/M05/M06 y la publicación requieren
autorización expresa.

## Decisión de R3 y autorización de M07 — 2026-11-21

El cronómetro de la sesión del ejercicio abierto es opcional. Permite iniciar,
pausar y reanudar. Recupera en pausa el último acumulado conservado tras
recarga, reapertura o fallo. El tiempo fuera de la app queda excluido.
El cronómetro solo afecta al tiempo de sesión. Guardar conserva el
comportamiento de M06 y D11 sigue pendiente. Comprobar acumulación, recuperación,
aislamiento por ejercicio y regresión de M06 antes de aceptar M07.
La autorización no incluye M08, commits ni publicación.

## Decisión de R11 y R12a y autorización de M08 — 2026-11-21

Se puede marcar manualmente un ejercicio como completado, también si la
respuesta se hizo en papel. La valoración es opcional e independiente.
Parte de «Sin valorar» y permite «Lo domino» o «Aún no lo domino». Debe
mostrarse su procedencia «Autoevaluación». Verificar persistencia,
aislamiento y conservación de respuesta confirmada, borrador y tiempo.
R12a se limita a esa procedencia. R12b queda pendiente para referencias
adjuntas en correcciones, y D11 para los módulos con eventos automáticos.
Los módulos posteriores y los commits requieren autorización expresa.

## Autorizaciones permanentes

- Implementar los módulos del roadmap dentro del límite autorizado en [docs/tanda.md](docs/tanda.md). La aceptación es delegada salvo cuando se exige la aceptación manual en navegador. Ese fichero es la única fuente de autorización de tanda.
- Commit local por módulo aceptado, con mensaje «Mxx: …». El ejecutor de Windows conserva el flujo local. Usa la pull request para entregas iniciadas en Cloud según la sección anterior.
- Con «Autónomo: no», adoptar la recomendación reversible, marcarla «provisional» en `docs/decisions.md` y seguir.
- Consultar al usuario solo por una regla clave del flujo principal de estudio todavía abierta, con dos o tres alternativas viables que cambien cómo estudia. Aplicar los acuerdos existentes. Resolver los detalles técnicos dentro del alcance y registrar las incidencias fuera de alcance en Ejecución.
- La cuota restante se consulta en Codex. Con 5 h al 3 % o menos, guarda el punto de control y espera hasta confirmar el 100 % y más del 1 % semanal para reanudar automáticamente. **Continuar** reanuda desde el punto guardado con una lectura nueva que confirme más del 3 % en 5 h y más del 1 % semanal. Al 1 % semanal o menos termina el ciclo y exige reanudación manual. El límite semanal tiene prioridad. Ante lectura incompleta, conserva el punto de control y consulta de nuevo antes de invocar IA. Los fallos de transporte mantienen su política de reintentos.
- Al terminar una tanda: resumen de 10 líneas y máximo 3 preguntas con recomendación.
- Registrar mis respuestas a decisiones, literales, en `docs/decisions.md`.
- Mantener `context.md` con las secciones fijas y en 100 líneas como máximo; el histórico va a `docs/log/`.

## Ejecución automática

- Consulta [docs/tanda.md](docs/tanda.md) y la [operación de la tanda autónoma](docs/operacion-autonoma.md). Registra los cambios de configuración de la tanda en un commit local.
- Con «Autónomo: sí», usa una propuesta estructurada con un identificador estable por requisito. Solo el ejecutor escribe la cola y el registro. Solo la categoría `flujo-principal` abre una consulta. Registra las soluciones técnicas y compruébalas con pruebas. Continúa las tareas independientes cuando una alternativa esté pendiente.
- Con «Aceptación UI: automática», incluye un guion por criterio según [frontend/e2e/README.md](frontend/e2e/README.md). El ejecutor prueba el candidato y guarda evidencia. Los criterios pendientes quedan en la bandeja.
- En modo autónomo, aplica la política de cierre por módulo de [docs/tanda.md](docs/tanda.md). M09 conserva las dos revisiones independientes OK. Cuando se requiera la doble revisión y ambas detecten hallazgos técnicos, registra cada causa, corrige y prueba el candidato. Exige evidencia de cada causa y OK incremental del intervalo exacto antes de solicitar dos revisiones completas nuevas. Limita la corrección automática a dos intentos por causa, incluso al reanudar. Conserva las paradas por desacuerdo, cambios fuera de alcance o decisiones reservadas. Avanza solo por trabajos autorizados cuyas dependencias estén cerradas y cuyo árbol sea seguro.
- Comprueba el plan con `pwsh -File scripts/auto/tanda.ps1 -Simulacro`.
- Ejecuta `pwsh -File scripts/auto/tanda.ps1`. Puedes limitar el recorrido con `-Modulo Mxx` y `-HastaFase N`. Codex usa los perfiles por fase de la tanda. `auto` toma la recomendación del catálogo y `default` usa el esfuerzo predeterminado del modelo. `Modelo` y `Esfuerzo` se conservan como respaldo.
- Con `Aceptación UI: manual`, la tanda pausa los cambios de `frontend/` tras la fase 2. Prueba en navegador los criterios que muestra el ejecutor y, si se cumplen, reanuda en fase 3 con `pwsh -File scripts/auto/tanda.ps1 -Aceptar Mxx`. Con `delegada`, Codex comprueba esos criterios.
- Relanza el mismo comando para retomar la fase guardada en docs/runs/. Conserva scripts/auto/logs/ y resuelve las decisiones bloqueantes en la cola.
- En revisión manual, lee el revision.md y guarda el resultado en la ruta indicada. Si persisten hallazgos, registra la corrección en un commit local del módulo y usa el revisor manual.

## Panel visual del roadmap

- En Windows, abre `Abrir panel.cmd` en la raíz del proyecto. El panel conserva el proceso autónomo al cerrar el navegador.
- Los ajustes del panel se guardan en un commit local de configuración. Aviso admite «sí» o «no». Chat de revisión permite ChatGPT o Claude.
- En **Ajustes**, cada fase muestra el modelo y esfuerzo recomendados del catálogo de Codex. Los cambios aplican a partir del siguiente lanzamiento.
- **Continuar** retoma el punto guardado. **Progreso** y **Pendientes** se pueden consultar durante la ejecución. El ejecutor registra las respuestas en el siguiente punto seguro y vuelve a planificar los módulos desbloqueados.
- Parar solicita un punto de control seguro. La acción de revisión copia el prompt al portapapeles y abre el proveedor seleccionado.
- La tanda regenera el panel tras cada fase y antes de salir.
- Fuera de la tanda, al aceptar un módulo, ejecuta `node scripts/roadmap/build.mjs`.
- `docs/roadmap.html` es un fichero generado localmente y no se comitea. Se abre desde disco.

## Segunda revisión

- Usa `.\scripts\revision.ps1 M08` para comparar M07 con M08. La base predeterminada es la etiqueta del módulo anterior.
- Para dar ambos extremos, usa `.\scripts\revision.ps1 -Base M03 -Final M04-M08`.

- Marca la revisión externa si el cambio toca datos, contratos de API o reglas de negocio.
- `Rutas con revisión` contiene patrones de PowerShell separados por comas y relativos a la raíz. El comodín `*` incluye rutas anidadas. Tras la fase 3, si alguna ruta del diff coincide, el ejecutor exige revisión aunque la ficha marque «no» y en ese caso registra `revision_forzada: true` en `docs/runs/Mxx.json`.
- Prompt de revisión: «Lee AGENTS.md y el contexto adjunto. Revisa el diff entre los commits indicados contra los criterios de aceptación del módulo. Señala hasta tres fallos concretos con archivo, impacto y caso de reproducción. Si no hay ninguno, responde OK. Indica qué no has podido comprobar.»
- Tras una revisión: verifica los hallazgos, corrige los confirmados, repite las pruebas y regístralo. Si no hay revisor con cuota, déjala pendiente en `context.md`.
