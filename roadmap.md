# DuoStudy — Roadmap por micro-módulos

Actualizado el 2026-12-05. M01–M08 están cerrados. M09 continúa en
fase 5. Se corrigieron los dos hallazgos de arranque HTTPS sobre el
legado opcional y la ubicación de SQLite. Quedan la aceptación TLS en
Chrome y Edge y las revisiones del candidato corregido. POSIX queda
como compatibilidad pendiente. M10 queda pendiente en fase 1.
Siguiente trabajo en [contexto de continuidad](context.md#próxima-acción).

## Antecedentes visuales y documentales — 2026-11-15

Retoque final visual (2026-11-15): pies, compacidad y limpieza CSS completados;
build correcto. Estado vacío conservado; sin lógica/commit, M03 pendiente.

Pasada visual adicional (2026-11-15) completada: contraste/simplificación,
formulario de temas a todo el ancho y movimiento sin rebote. Build correcto;
sin cambios funcionales. M03 pendiente de aceptación del usuario, sin commit.

Nota incremental — 2026-11-15: refinamiento visual autorizado de las pantallas
existentes implementado; build con TypeScript y Vite correcto, revisión de
320–1440px, teclado y movimiento reducido con datos temporales. Sin cambios de
lógica/dependencias, sin linter por instrucción expresa. Licencias en
docs/third-party y detalle en docs/modules/M03.md. Sin commit/publicación;
M03 pendiente de aceptación del usuario, M04+ no autorizado.

Actualización 2026-11-15: M01 aceptado y cerrado en `5c0f161`, con evidencia
reproducible en `docs/evidence/M01.md`. M02 autorizado con React, TypeScript y
Vite; aceptado y cerrado junto con su refinamiento visual el 2026-11-15.
Ficha `docs/modules/M02.md` y evidencia reproducible `docs/evidence/M02.md`.
M02 cerrado en `7cd0e28`. M03 implementado y comprobado, pendiente de aceptación.
M04–M45 pendientes y no autorizados; M03 sin commit hasta aceptación.

Se preparó la [guía de aceptación de M03](docs/acceptance/M03.md).
El mantenimiento documental no acepta el módulo ni abre nuevos trabajos.

## 1. Forma de trabajo

Cada micro-módulo debe tener:

- Un resultado concreto.
- Requisitos afectados.
- Archivos previstos.
- Criterios de aceptación.
- Pruebas proporcionadas al riesgo.
- Decisiones pendientes y límites de alcance.

Antes de programarlo, crear su ficha en docs/modules/Mxx.md.
La ficha puede ser breve; no duplicar toda la especificación.

No avanzar por haber escrito código:
avanzar cuando el resultado pueda comprobarse.

No construir inicialmente infraestructura de todos los módulos.

## 2. Primer incremento usable

Objetivo:
crear una asignatura, añadir un ejercicio, realizar un intento,
guardar manualmente y recuperarlo tras reiniciar.

No necesita IA, gemas ni correos para ser útil.

| Paso | Micro-módulo | Hecho cuando |
|---|---|---|
| M01 | Backend y persistencia de perfil/asignaturas | Crear y consultar asignaturas mediante la API; los datos sobreviven al reinicio. |
| M02 | Pantalla de asignaturas | Crear y seleccionar una asignatura desde el navegador. |
| M03 | Temas | Crear y consultar temas dentro de la asignatura seleccionada. |
| [M04](docs/modules/M04.md) | Ejercicios de texto | Añadir y abrir un ejercicio asociado a un tema. |
| [M05](docs/modules/M05.md) | Intento y borrador | Escribir una respuesta y distinguirla del progreso guardado. |
| [M06](docs/modules/M06.md) | Guardado manual | Recuperar el borrador por ejercicio tras recarga, cierre o fallo. Solo Guardar confirma y reemplaza la respuesta. |
| [M07](docs/modules/M07.md) | Cronómetro de sesión | Iniciar, pausar y reanudar. Recuperar en pausa el último tiempo de cada ejercicio sin contar el tiempo fuera de la app. |
| [M08](docs/modules/M08.md) | Completar y valorar | Completar aunque no haya respuesta guardada. Autoevaluar el dominio independientemente y mostrar su procedencia. |

R4 y R3 cuentan con decisiones expresas para M06 y M07. R11 y R12a
cuentan con decisión expresa para M08. Los textos históricos siguen
pendientes. R12b se reserva para correcciones con referencias adjuntas
y D11 para los módulos que generen eventos automáticos.

## 3. Materiales, exámenes y portabilidad

| Paso | Micro-módulo | Hecho cuando |
|---|---|---|
| M09 | Adjuntar material local | Asociar un archivo y su referencia a un ejercicio. |
| M10 | Examen dividido | Abrir un examen y guardar por separado sus ejercicios. |
| M11 | Exportación | Generar una exportación versionada del progreso y referencias. |
| M12 | Importación | Validar y restaurar una exportación sin sobrescribir silenciosamente datos inválidos. |

Precisar si se exportan también los archivos originales.
No suponer esa política a partir del requisito de exportar progreso.

## 4. Integración de IA

| Paso | Micro-módulo | Hecho cuando |
|---|---|---|
| M13 | Contrato de proveedor y selector | El estudio usa una interfaz de IA sustituible y permite seleccionar una configuración. |
| M14 | Primera integración real | Solicitar una ayuda y gestionar un fallo sin perder el intento. |
| M15 | Ayudas graduadas y análisis | Aplicar R1 y R10 con casos verificables. |
| M16 | Corrección y referencias | Identificar procedencia y versión; admitir método alternativo y material ilegible. |

Antes de M14:
elegir un mecanismo admitido y conocer sus costes.

Un proveedor simulado sirve para pruebas, pero no acredita
que la integración real funcione.

## 5. Motor temporal y rachas

| Paso | Micro-módulo | Hecho cuando |
|---|---|---|
| M17 | Actividades y fechas | Atribuir una actividad una sola vez, con zona horaria y reloj controlable. |
| M18 | Racha diaria | Cumplir por actividad válida e incrementar según la regla acordada. |
| M19 | Vencimiento por asignatura | Calcular el plazo desde el primer y último ejercicio con pruebas de borde. |
| M20 | Contador semanal | Aplicar bloques y semanas protegidas conforme a una regla documentada. |
| M21 | Pausa y estados de asignatura | Congelar y reanudar; desactivar, archivar y borrar conservando lo acordado. |

Antes de M17–M20:
cerrar el tratamiento de medianoche y de bloques parcialmente protegidos.

Pruebas relevantes:

- Antes, durante y después del límite.
- Sesión cruzada por medianoche.
- Primer ejercicio.
- Repetición de ejercicio mediante nuevo intento.
- Reapertura tras varios días.
- Cambios de horario estacional.

## 6. Protectores

| Paso | Micro-módulo | Hecho cuando |
|---|---|---|
| M22 | Inventario de pruebas | Registrar unidades separadas por tipo y alcance sin depender todavía de gemas. |
| M23 | Consumo diario general | Consumir por cada día incumplido sin duplicar al reabrir. |
| M24 | Consumo diario de asignatura | Consumir por cada día que requiere cobertura después del plazo semanal. |
| M25 | Semanal individual | Activar, finalizar y preservar los plazos ganados mediante ejercicio. |
| M26 | Semanal global y prioridades | Cubrir general/asignaturas y congelar las individuales. |
| M27 | Estimador | Mostrar el consumo al final del día y las rachas en riesgo. |

No integrar precios aún no aprobados.
Usar inventario controlado para comprobar el motor.

## 7. Objetivos y economía

| Paso | Micro-módulo | Hecho cuando |
|---|---|---|
| M28 | Periodos y plantillas | Generar tres objetivos diarios y tres semanales compatibles. |
| M29 | Aportes de actividad | Una actividad avanza varios objetivos sin duplicar sus ejercicios por el cierre de examen. |
| M30 | Sustituciones | Aplicar cuotas, reinicio individual y actividad posterior; un fallo conserva todo. |
| M31 | Registro de gemas | Conceder una sola recompensa por causa y mantener saldo comprobable. |
| M32 | Tienda | Comprar inventario, descontar gemas y conservar las reglas de activación. |
| M33 | Cofres e inicio de sesión | Conceder según la política económica aprobada. |
| M34 | Niveles y logros | Registrar avances y recompensas sin contar dos veces el mismo trabajo. |

Antes de M28:
aprobar las plantillas y su viabilidad para el catálogo disponible.

Antes de M31–M34:
aprobar premios, precios, reclamación y límites.

Verificar ingresos y gastos con escenarios reproducibles.
Las simulaciones no sustituyen los datos de uso posteriores.

## 8. Perfil y semana perfecta

| Paso | Micro-módulo | Hecho cuando |
|---|---|---|
| M35 | Historial visual | Distinguir actividad, protección, pausa y pérdida por racha. |
| M36 | Semana perfecta | Evaluar cada bloque una vez y conceder la recompensa correspondiente. |

Antes de M36:
definir participantes cuando cambian las asignaturas a mitad del bloque.

## 9. Correos con el ordenador apagado

Realizar una prueba técnica temprana y aislada del proveedor,
sin publicar la aplicación ni enviar correos a terceros.

| Paso | Micro-módulo | Hecho cuando |
|---|---|---|
| M37 | Prueba de envío externo | Un aviso de prueba autorizado llega con el proceso local detenido. |
| M38 | Estado mínimo externo | Comunicar vencimientos y cobertura con revisión identificable. |
| M39 | Planificación de avisos | Preparar correos una hora antes según la tolerancia acordada. |
| M40 | Cancelación y duplicados | Un nuevo estado invalida avisos pendientes anteriores. |
| M41 | Desconexión y recuperación | Mostrar última actualización y reintentar sin repetir envíos. |

Como propuesta futura, M37 podría adelantarse como prueba independiente.
Requiere autorización expresa.

La programación debe seguir funcionando con el ordenador apagado.
La información nueva necesita conexión para llegar al servicio.

No enviar materiales ni respuestas al servicio de avisos
si solo necesita fechas y cobertura.

## 10. Cierre del MVP ampliado

| Paso | Micro-módulo | Hecho cuando |
|---|---|---|
| M42 | Revisión de reglas combinadas | Probar estudio, pausa, protección y objetivos juntos. |
| M43 | Recuperación y portabilidad completas | Restaurar progreso e inventario con consistencia. |
| M44 | Ejecución local sencilla | Iniciar mediante instrucciones reproducibles y configuración documentada. |
| M45 | Auditoría de alcance | Cada requisito implementado tiene evidencia; lo pendiente queda identificado. |

## 11. Primera ficha de implementación (histórico de M01)

M01 está cerrado en `5c0f161`. El siguiente relato conserva su entrega previa
a la aceptación; sus pasos pendientes no son instrucciones vigentes.

ID: M01
Título: Perfil local y persistencia de asignaturas
Estado: cerrado; aceptado expresamente por el usuario el 2026-11-12

Objetivo:
crear la primera base persistente del producto.

Alcance:

- Estructura mínima del backend.
- SQLite y primera migración.
- Un perfil local.
- Tabla de asignaturas.
- Crear y listar asignaturas mediante la API.

Archivos previstos:

- backend/app/main.py
- backend/app/db/
- backend/app/modules/catalog/
- backend/migrations/
- backend/tests/integration/
- docs/modules/M01.md

Criterios de aceptación:

1. El backend arranca con instrucciones documentadas.
2. Existe un perfil local.
3. Se puede crear una asignatura y consultar su identificador y nombre.
4. Reiniciar el backend conserva la asignatura.
5. Una entrada inválida no produce un registro parcial.

Validación:
prueba de integración con una base temporal: crear mediante la API en un
proceso del backend, cerrarlo y consultar identificador y nombre desde un
segundo proceso distinto que abre la misma base. Reabrir solo una conexión
no acredita este criterio. Comprobar también el perfil local único.

Fuera del módulo:
frontend, IA, temporizador, rachas, protectores, gemas y correo.

Entrega:
Código y comandos en `README.md`; ficha y contexto actualizados.
Resultado ejecutado el 2026-11-12: 26 pruebas correctas en 4,41 s;
`pip check` sin incompatibilidades. Se verificaron migración vacía/repetida,
perfil único, API, entradas inválidas, rollback e integridad. La persistencia
se comprobó por HTTP entre procesos distintos (20908 y 27016), con cierre
limpio del primero antes del segundo. Comprobación PowerShell adicional
con migración, Uvicorn, POST/GET y HTTP 422 correctos sobre una base temporal.

Preparación conservada en el commit local `c9e31e3`; entrega sin publicar.
Limitaciones: Windows/Python 3.12.9, sin pruebas de carga alta, cortes de
alimentación ni recuperación de corrupción. Siguiente paso: validación del
usuario de M01; no iniciar M02 ni otros módulos.

Revisión previa a aceptación (2026-11-12): instalación limpia desde el índice Git
con 26 pruebas originales correctas y pip check correcto. Corregido un HTTP 500
al serializar ciertos errores de entrada; tres regresiones añadidas y las 23
pruebas API afectadas correctas. Evidencia detallada en la ficha M01.
Demostración temporal abierta en http://127.0.0.1:8000/docs.
Se mantiene pendiente la aceptación funcional; sin commit de implementación.

## 12. Mantenimiento de contexto

Después de cada paso actualizar:

- Estado: pendiente, en curso, terminado o bloqueado.
- Resultado observable.
- Pruebas ejecutadas.
- Decisiones introducidas.
- Siguiente paso.

Antes de iniciar el siguiente:
leer la ficha, sus requisitos y los contratos directamente afectados.
No cargar innecesariamente todos los módulos.

## Validación funcional delegada

Validación funcional delegada al agente (2026-11-12): nueva base temporal,
POST de Álgebra con HTTP 201 (id=1), GET HTTP 200, nombre en blanco con HTTP
422 y listado inalterado. Reinicio entre procesos 28688 y 28636 sobre la
misma base: GET HTTP 200, mismo id/nombre. Sin fallos; ambos procesos cerrados.
Evidencia en la ficha M01 y en `%TEMP%/DuoStudy-M01-functional-difxvjcs/validation.json`.
Sin uso de la base personal, cambios de código, commits ni avance a M02.
La comprobación funcional la realizó el agente; no se atribuye aceptación al usuario.

## Cierre de M01 — aceptación del usuario

El 2026-11-12 el usuario confirma: «Valido M01 con los resultados de las cuatro
comprobaciones». M01 queda cerrado. Las anotaciones anteriores de aceptación
pendiente describen el historial previo a esta confirmación.
Evidencia durable y reproducción: `docs/evidence/M01.md` (desde la raíz).
El commit de cierre contiene exclusivamente M01 y su documentación.

## Entrega M02 — 2026-11-15 (histórico previo al cierre)

M02 está cerrado en `7cd0e28`; las referencias a aceptación pendiente de este
apartado describen su entrega antes de la confirmación posterior.

Pantalla real en español para listar, crear y seleccionar asignaturas. Incluye
carga, vacío, errores de conexión, validación junto al campo y bloqueo mientras
se guarda. Comprobada desde navegador con SQLite temporal: alta HTTP 201,
persistencia al recargar, selección, nombre inválido, caída y recuperación del
backend. Doble clic con latencia: un solo POST; compilación final correcta.

Instalación reproducible con `npm ci`, Node 22.17.1 y archivo de bloqueo.
Backend M01 sin cambios. Selección no persistida, sin funciones de temas.
La entrega permanece sin commit y pendiente de aceptación del usuario.
Siguiente paso: revisar M02; M03 continúa pendiente y no autorizado.

Refinamiento visual posterior (2026-11-15): banner compacto con catálogo,
acceso móvil al formulario, contraste y tipografía mayores, selección en tarjeta
sin panel redundante, mensajes simplificados y distribución intermedia mejorada.
Probados creación, recarga, teclado/ratón, validación, doble envío, desconexión
y recuperación con datos temporales. Cinco anchos revisados (320–1440 px) y
compilación final correctos. Evidencia en `docs/evidence/M02.md`. Continúa
pendiente de aceptación funcional, sin commit ni avance a M03.


## Cierre de M02 — 2026-11-15

El usuario confirma: «Acepto M02 y su refinamiento visual». M02 queda aceptado
y cerrado con la evidencia reproducible de `docs/evidence/M02.md`. Las notas
anteriores de aceptación pendiente describen el historial previo. El commit
de cierre contiene únicamente la pantalla M02 y su documentación.

## Entrega M03 — 2026-11-15 (histórico previo a la aceptación)

Apertura explícita de asignatura, temas reales, creación y vuelta al catálogo.
Tabla/migración/API mínimos; reglas y persistencia en backend. Pruebas de
separación, migración desde M01, validación, transacciones, 404 y persistencia
entre procesos correctas. Suite inicial 41 correctas; tras corregir rango del
identificador, 15 afectadas correctas (44 casos actuales). Compilación correcta.

Navegador con datos temporales: recarga, reinicio, doble envío, caída/recuperación,
teclado y adaptación 320–1440 comprobados. Evidencia `docs/evidence/M03.md` y
ficha `docs/modules/M03.md`. Limitaciones allí documentadas. Aplicación local
arrancada; siguiente paso: aceptación del usuario de M03, sin commit ni avance a M04.

Corrección posterior a revisión independiente (2026-11-15): rutas inválidas
separadas del catálogo y 404 sin formulario/banner/reintento de conexión.
Pruebas nuevas de navegador con datos temporales: rutas 0/texto/id no seguro,
999, vuelta, teclado/móvil y recuperación de red correctas; build final correcto.
No hubo ejecución nueva de pytest ni resultado exitoso del intento interrumpido
de la revisión independiente. Evidencia histórica y nueva separadas en la ficha.
M03 continúa pendiente de aceptación, sin commit ni avance a M04.

Mantenimiento documental posterior (2026-11-15): resúmenes y antecedentes
armonizados; guía de aceptación con comandos, base temporal, parada/reinicio
y resultados esperados. La revisión de 44 pruebas/5,69 s es comunicada por el
usuario, no ejecutada aquí. Comprobaciones nuevas: 16 focalizadas correctas,
persistencia entre procesos, build/TypeScript, pip check y arranque/proxy de demo
vacía correctos. Evidencia histórica separada. Esperar aceptación de M03.

## Aceptación delegada de M03 — 2026-11-20

M03 aceptado por Codex mediante la delegación expresa del usuario. La suite
completa de 44 pruebas backend, el build TypeScript/Vite y los 12 pasos del
guion pasaron con datos sintéticos y base temporal. Se corrigió el contraste
del foco y se verificaron teclado, cuatro anchos, estado de carga y doble
envío, incluidos dos reinicios reales de la API.
[Evidencia y límites](docs/evidence/M03.md#aceptación-delegada--2026-11-20).

En la verificación se conservó el índice. El usuario autorizó posteriormente
el commit local exclusivo de M03. El siguiente frente previsto es M04,
ejercicios de texto por tema.

## Aceptación delegada de M04 — 2026-11-20

Crear, listar y abrir ejercicios de texto por tema queda aceptado por
delegación. 69 pruebas backend, build y navegador correctos, con dos
reinicios reales y regresión de M03. Se inicia M05 y queda pendiente el
commit de M04. [Evidencia de M04](docs/modules/M04.md#aceptación-delegada--2026-11-20)

## Aceptación delegada de M05 — 2026-11-20

Respuesta editable como borrador en memoria por ejercicio y con aviso
de recarga y cierre. Navegador, build, 69 pruebas backend y regresión M04
correctos. M04–M05 quedan aceptados y sin commit. El guardado manual y la
recuperación de intentos de M06 dependen de resolver R4 y de una autorización
expresa. [Evidencia de M05](docs/modules/M05.md#aceptación-delegada--2026-11-20)
· [Estado vigente](context.md#próxima-acción)

## Autorización de M06 — 2026-11-21

Guardado explícito de la respuesta, con copia de borrador recuperable
por ejercicio tras recarga, cierre normal o fallo. Aceptación delegada
según el recorrido A/B en la [ficha M06](docs/modules/M06.md).

## Aceptación delegada de M06 — 2026-11-21

El guion A/B pasó en Chromium con SQLite temporal. A siguió confirmada
al recuperar el borrador B tras recarga, cierre normal y cierre forzado.
Después de pulsar Guardar, B reemplazó A y persistió tras reiniciar la API.
86 pruebas de backend, build y regresión M04 correctos. M06 sigue sin
commit. La siguiente revisión aborda R3 y el alcance de M07. D11 queda
pendiente para módulos con eventos automáticos.
[Evidencia de M06](docs/modules/M06.md#aceptación-delegada--2026-11-21)

## Aceptación delegada de M07 — 2026-11-21

Cronómetro opcional por ejercicio, acumulación al reanudar y recuperación
en pausa tras recarga, cierre normal y cierre forzado. Pasaron el guion
M07, la regresión M06, el build y 100 pruebas backend. Guardar la respuesta
dejó intacto el acumulado. M07 sigue sin commit. M08 requiere revisar
R11–R12, acordar su alcance y recibir autorización. D11 queda pendiente.
[Evidencia de M07](docs/modules/M07.md#aceptación-delegada--2026-11-21)

## Aceptación delegada de M08 — 2026-11-21

Completitud manual y autoevaluación opcional persistentes por ejercicio.
El guion validó que se puede completar sin respuesta ni valoración, el
reinicio conservó la procedencia y las dos acciones preservaron respuesta,
borrador y tiempo. Pasaron la suite backend de 113 pruebas, el build y la
regresión de M07. M09 y el commit de M08 requieren autorización expresa.
R12b y D11 siguen pendientes.
[Evidencia de M08](docs/modules/M08.md#aceptación-delegada--2026-11-21)
