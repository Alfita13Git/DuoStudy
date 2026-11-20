# DuoStudy — Contexto de continuidad

Actualizado el 2026-11-20. M01 y M02 cerrados en `5c0f161` y `7cd0e28`.
M03 aceptado por delegación y cerrado en Git local con autorización expresa.
El siguiente módulo previsto en el roadmap es M04.

## Notas visuales de M03 — 2026-11-15 (histórico)

Retoque final visual (2026-11-15): pies sin salto forzado, tarjetas de mínimo
148px y retirada de tres reglas CSS sin uso; estado vacío intacto. Build con
TypeScript/Vite correcto; sin lógica ni commit. M03 pendiente de aceptación.

Pasada visual adicional (2026-11-15): simplificación de etiquetas/iconos, contraste
secundario 5,33:1, formulario de temas completo y easing sin rebote. Build y
comprobación responsive/movimiento reducido correctos; lógica, ayudas y mensajes
intactos. Detalle en ficha M03. Pendiente aceptación del usuario, sin commit.

Nota incremental — rediseño visual autorizado, 2026-11-15: cabecera, tarjetas,
temas en columna y Nunito local con licencias en docs/third-party. Sin cambios
de lógica, formularios, mensajes ni dependencias. Build (tsc + Vite) y revisión
responsive/teclado/movimiento reducido correctos sobre datos temporales; detalle
en docs/modules/M03.md. Sin linter por instrucción del usuario. Sin commit;
M03 continúa pendiente de aceptación. Esta nota sucede al mantenimiento
documental histórico descrito más abajo. Siguiente paso: revisión del usuario.

## 1. Usuario y enfoque

Proyecto personal de Adrián, estudiante de Ingeniería Informática
en la UCLM, desarrollado individualmente con ayuda de IA.

DuoStudy debe ayudar a empezar y mantener el estudio de problemas
y exámenes largos. La experiencia motivacional toma como referencia
Duolingo, adaptada a asignaturas universitarias.

No existe un temario cerrado para el producto.
Las asignaturas, temas y ejercicios serán datos del usuario.
ISO se ha utilizado como ejemplo, no como única materia soportada.

## 2. Estado real

| Módulo | Estado vigente |
|---|---|
| M01 | Aceptado y cerrado, `5c0f161`. |
| M02 y refinamiento | Aceptados y cerrados, `7cd0e28`. |
| M03 | Aceptado por delegación y cerrado en Git local el 2026-11-20. |
| M04 y posteriores | Consultar autorización vigente y roadmap. |

Los stacks existentes están aprobados para M01–M03. La evidencia vigente está
en [M03](docs/evidence/M03.md#aceptación-delegada--2026-11-20). La autorización
de implementación y la de commit son independientes.

### Antecedentes de preparación (histórico)

En este chat se han realizado:

- Elicitación de requisitos.
- Dos debates sobre rachas y objetivos.
- Aclaraciones posteriores del usuario.
- Una propuesta económica calculada.
- Una propuesta de arquitectura y roadmap.

En la fase inicial no se había escrito código. Tras la autorización del usuario,
M01 está implementado y comprobado; evidencia actual en §11.
El 2026-11-12 se revisó la carpeta: solo contenía los tres documentos,
sin código ni repositorio Git. Se inicializó Git localmente en `main`.

Los precios, plantillas y tecnologías fuera de los stacks autorizados siguen siendo propuestas.
En aquella fase se aprobaron el stack de M01 y después React/TypeScript/Vite
para M02; el alcance vigente incluye su reutilización en M03 (véase §5).

## 3. Lecturas obligatorias para continuar

1. architecture_and_requirements.md: requisitos y pendientes.
2. roadmap.md: orden de trabajo y criterios de aceptación.
3. Este archivo: estado y decisiones actuales.

Si un documento contradice una respuesta posterior del usuario,
prevalece esa respuesta y se actualizan los documentos.

## 4. Resumen histórico y decisiones confirmadas

### Estudio — resúmenes H y confirmación específica

Los puntos procedentes de R1–R14 son resúmenes históricos H, no textos
originales completos ni requisitos cuya implementación se haya verificado.
R6 permanece eliminado. La repetición mediante un intento nuevo es C (ES-02).

- Problemas y exámenes por partes.
- Temporizador y guardado manual.
- Ayuda de IA graduada, selección de modelo y referencias.
- Completar no implica dominar.
- Repetir un ejercicio mediante un intento nuevo cuenta.
- Las correcciones deben mostrar su procedencia.
- El material ilegible no debe completarse inventando contenido.

R1–R14 están congelados, pero falta recuperar su redacción completa.

### Rachas

- Una general diaria.
- Una semanal por asignatura, iniciada con su primer ejercicio.
- Un ejercicio corto cumple el día.
- El estudio manual o preguntas/explicación requieren cinco minutos;
  no se acumulan sesiones cortas para ese mínimo.
- El plazo semanal termina al finalizar el séptimo día completo
  posterior al último ejercicio.
- El contador semanal muestra semanas mantenidas.
- La protección conserva el contador sin aumentarlo.
- El perfil distingue actividad real y uso de protección.

### Semana perfecta

- Bloques de siete días desde el inicio.
- Cumplir los siete días y mantener las asignaturas sin necesitar protección.
- Tener un protector activo no la invalida si se estudia lo necesario.
- Debe dar una recompensa alta en gemas; importe pendiente.

### Protectores

- Diario general y diario de asignatura separados.
- Un diario se consume por cada día incumplido correspondiente.
- Semanal global cubre la general y las asignaturas.
- Semanal individual cubre solo su asignatura.
- Se pueden comprar y almacenar múltiples unidades.
- Los semanales se activan manualmente.
- No se activa otro del mismo tipo y alcance mientras siga activo.
- Una global congela la duración restante de las individuales.
- Prioridad: global, individual aplicable, diario correspondiente.
- Al terminar una semanal, se usan diarios si la racha los necesita.
- Terminar una protección no borra el plazo ganado estudiando.
- Reabrir no debe cobrar otra vez un vencimiento ya resuelto.
- Se muestra una estimación de consumo al finalizar el día.

### Pausas y asignaturas

- Pausa general o individual.
- Conserva contador y tiempo restante.
- No consume protección ni aumenta racha.
- Congela protecciones semanales afectadas.
- Los objetivos siguen renovándose durante una pausa general.
- Desactivar excluye de nuevos objetivos y pausa la racha.
- Archivar también retira del listado habitual.
- Borrar conserva el historial estadístico.

### Objetivos

- Tres diarios y tres semanales.
- Semanales de una batería de diez tipos.
- Orden por esfuerzo o duración.
- Los semanales pueden completarse en un día.
- Una actividad puede avanzar varios objetivos.
- Un cambio diario y tres semanales.
- Sustitución individual, nuevo progreso a cero.
- Solo cuenta actividad posterior a la sustitución.
- Los demás objetivos quedan intactos.
- Los objetivos recompensados están bloqueados.
- Fallo o cancelación no gastan el cambio.
- El examen no duplica ejercicios ya contabilizados.
- Recompensa individual y conjunta.

### Tiempo

- Sesiones y minutos cruzados por medianoche se atribuyen
  al día de inicio.
- Falta resolver su interacción con el cierre automático del día.

### Correos

- Avisos una hora antes de consumir protectores o perder rachas.
- Funcionan con aplicación cerrada y ordenador apagado.
- Deben actualizarse según actividad y protección.
- Objetivo de coste cero.
- Hace falta comunicar vencimientos y cobertura a un servicio externo.
- Ese servicio no puede conocer cambios locales sin conexión.

## 5. Arquitectura: aprobación limitada a M01–M03

[C, 2026-11-12] Para M01: Python 3.12, FastAPI, SQLite, SQLAlchemy,
Alembic y pytest. Autorización posterior: React + TypeScript + Vite para M02.
M03 reutiliza estos stacks aprobados, limitado a temas por asignatura.
El resto de esta arquitectura sigue siendo P.

- React + TypeScript + Vite para las pantallas M02/M03 (C).
- Python + FastAPI para el backend.
- SQLite para persistencia local.
- Monolito modular.
- Adaptadores independientes para IA y correo.
- Un perfil local inicial, sin construir todavía un sistema de cuentas
  públicas o autenticación multiusuario.

Motivo:
permite desarrollar por módulos, comprobar reglas temporales
independientemente de la interfaz y mantener los datos localmente.

El envío de correos es una extensión externa acotada.
No implica publicar la aplicación ni sincronizar todos los materiales.

Google Apps Script es un candidato para correo programado gratuito,
pendiente de validación práctica de cuotas, acceso y precisión.

La integración con ChatGPT no está técnicamente decidida.
No asumir API gratuita incluida en una suscripción ni acceso a cookies
o sesiones privadas del navegador.

## 6. Economía: propuesta, no decisión

Modelo base:

- Diarios: 10/20/30 gemas y 20 por completar los tres.
- Cofre esperado: 10 gemas al día.
- Semanales: 40/70/100 y bonus conjunto de 50.
- Inicio de sesión semanal: 20.
- Semana perfecta: 300.

Semana completa y perfecta:
1.210 gemas esperadas, sin niveles ni logros.

Precios iniciales:

- Diario general: 150.
- Diario de asignatura: 60.
- Semanal individual: 360.
- Global para cinco asignaturas de referencia: 2.250.

Los cálculos son teóricos, no estadísticas de usuarios reales.
La fórmula de precio por número de asignaturas y los límites de XP
requieren aprobación y revisión de casos de abuso.

## 7. Riesgos y decisiones abiertas

- Textos originales incompletos de R1–R14.
- Guardado manual frente a eventos temporales automáticos.
- Sesiones que terminan después del cierre del día.
- Bloques parcialmente pausados o protegidos.
- Asignaturas que cambian de estado durante una semana perfecta.
- Pausas individuales sobre protección global.
- Política definitiva de premios y precios.
- Integración real con IA.
- Datos externos desactualizados y tolerancia de los correos.

No resolver preferencias del usuario silenciosamente.
Las decisiones rutinarias de implementación sí pueden documentarse
como propuestas técnicas.

## 8. Próximo trabajo

M03 queda cerrado. La propuesta para el módulo siguiente es:

1. **Alcance de M04.** Autorizar el módulo mínimo, mantener la pausa o ajustar
   el alcance. Recomiendo reutilizar el stack vigente y permitir añadir y abrir
   ejercicios con título y enunciado de texto plano, introducidos manualmente y
   asociados a un tema. La aceptación comprobaría separación y persistencia.
   Con esa autorización se prepara la ficha M04 y se implementa el recorrido.
   Intentos, guardado de respuestas, temporizador, adjuntos e IA corresponden
   a módulos posteriores.

Las reglas de guardado R4 y los textos originales relevantes quedan pendientes
antes de M05–M08 según el roadmap.

## 9. Protocolo de continuidad

Al terminar cada micro-módulo:

- Actualizar roadmap con estado y evidencia.
- Registrar decisiones relevantes.
- Indicar pruebas ejecutadas y limitaciones.
- Actualizar este archivo con el siguiente paso concreto.

No marcar funcionalidades como implementadas por haberlas diseñado.

## 10. Preparación local — 2026-11-12 (histórico)

Los apartados cronológicos desde aquí conservan el historial de entrega y
revisión. Las menciones de M01/M02 pendientes y las prohibiciones de avance
corresponden a esas fechas, superadas por sus cierres posteriores. Los PID/URL
antiguos no prueban que una demostración siga activa; el mantenimiento actual
figura al final. No se atribuyen estas comprobaciones a la sesión actual.

El agente llevará el desarrollo y las comprobaciones; el usuario validará
las decisiones de producto y cada entrega. El encargo inicial se limitó a preparar, sin implementar ni publicar.
La aprobación posterior autoriza exclusivamente M01; no autoriza publicación.

Preparados `AGENTS.md`, `.gitignore`, `docs/preparation.md` y la ficha
propuesta `docs/modules/M01.md`. Los tres documentos originales siguen
en la raíz. Al finalizar aquella preparación todavía no se habían instalado
dependencias ni creado código funcional; la implementación posterior consta en §11.

Git 2.54.0.windows.1, Python 3.12.9 mediante `python`, Python 3.14.5
por defecto mediante `py`, Node.js v22.17.1 y npm 11.19.1 disponibles.
Se comprobó ejecución básica de Python/SQLite y Node.js.

No hay contradicciones funcionales que bloqueen el alcance de M01.
El desajuste de aprobación tecnológica se resolvió el 2026-11-12
con la autorización expresa del stack de M01, sin aprobar el resto del diseño. Los pendientes de módulos
posteriores no bloquean el catálogo inicial.

Preparación validada por el usuario el 2026-11-12. M01 fue autorizado; su
entrega implementada sigue pendiente de validación. M02–M45 no están autorizados.
Los materiales personales se guardan en `data/`, excluida de Git.
La persistencia se ha comprobado cerrando un proceso y consultando desde otro.

## 11. Entrega M01 — 2026-11-12

- Resultado: migración `0001_perfil_asignaturas`, perfil local único y API
  `POST /asignaturas` / `GET /asignaturas`, sin funciones de módulos posteriores.
- Stack aprobado instalado en `backend/.venv` con Python 3.12.9; dependencias
  fijadas en `backend/requirements.lock`. Sin instalaciones globales.
- Pruebas ejecutadas: `python -m pytest -q -s` desde el entorno del backend,
  **26 passed in 4.41s**, sin avisos. La prueba HTTP usó procesos distintos
  (PID 20908 y 27016), con cierre limpio entre ellos y datos persistentes iguales.
- Migración vacía y repetida, esquema/modelo, perfil único, claves ajenas,
  validación, rollback ante fallo simulado e integridad SQLite comprobados.
- `python -m pip check`: `No broken requirements found.`
- Comprobación adicional en PowerShell: migración por CLI y Uvicorn en loopback,
  POST/GET de `Álgebra` correctos y entrada en blanco con HTTP 422.
- Todas las comprobaciones usaron datos sintéticos en directorios temporales.
  No se creó la base viva ni se movieron materiales personales.
- Decisiones rutinarias: ruta absoluta configurable con `DUOSTUDY_DB_PATH`,
  base por defecto fuera de OneDrive, migración explícita, nombres estrictos
  recortados y sin carácter nulo, sin unicidad por nombre ni campos de cliente
  para seleccionar perfil. El contrato completo está en `README.md`.
- Se ajustó el cliente de pruebas a `httpx2` para la versión instalada de
  Starlette; la advertencia detectada en la primera ejecución quedó resuelta.
- Punto de control previo al código: commit local `c9e31e3`. La implementación
  y la documentación de entrega quedan como cambios locales para revisión;
  no se añadieron remotos ni se publicó nada.
- Limitaciones: verificado en Windows/Python 3.12.9; no se han probado otros
  sistemas, carga alta, cortes de alimentación ni recuperación de corrupción.
  R1–R14 permanecen H (R6 eliminado); D01–D12 no se han resuelto anticipadamente.
- Siguiente paso: validación del usuario de M01. M02 no iniciado.

## 12. Revisión de entrega y demostración — 2026-11-12

Revisado el índice contra AGENTS.md y los seis criterios de M01. Instalación
limpia desde los 33 archivos preparados y requirements.lock: pip check correcto,
26 pruebas originales correctas (4,18 s). No faltan dependencias de ejecución.
Corregido un fallo que devolvía 500 al serializar errores de Unicode mal formado
o nombres numéricos no finitos; ahora devuelve 422 sin reproducir datos inválidos.
Añadidas tres regresiones específicas y ejecutadas las 23 pruebas de API afectadas
(0,80 s), todas correctas. No se repitieron los seis casos de base/procesos.
README con rutas relativas portables. Sin credenciales, datos de aplicación,
materiales ni entornos en Git; se conserva el contexto histórico del usuario.

Demostración abierta: http://127.0.0.1:8000/docs, PID 27028.
Base de demostración exclusivamente temporal:
`%TEMP%/DuoStudy-M01-demo-4fd04092-99b7-4ff1-890e-ac44c1abce84/duostudy.sqlite3`.
El proceso queda en ejecución para revisión manual, con catálogo inicialmente vacío.
Para detener solo esta demostración en la misma sesión: `Stop-Process -Id 27028`.
La dirección y PID son evidencia de esta sesión, no configuración permanente.
M01 continúa pendiente de aceptación funcional. No hay commit de implementación
ni avance a M02; correcciones preparadas en el índice de Git.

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

## Inicio de M02 — 2026-11-15

Se retoma la autorización expresa de M02 tras el cierre de M01. Ficha creada
antes de programar. React/TypeScript/Vite, API real y pruebas de navegador con
base temporal. Node 22.17.1 y npm 11.19.1 conservados. Sin publicación.

## Entrega M02 — 2026-11-15

- M01 cerrado en `5c0f161`; su evidencia permanece en `docs/evidence/M01.md`.
- Pantalla de asignaturas real: creación, listado, selección, validación junto
  al campo, carga, vacío, errores recuperables y protección de envío en curso.
- React 19.3.1, TypeScript 5.9.3, Vite 8.3.8; dependencias fijadas y archivo
  de bloqueo conservado. `npm ci` y compilación final correctos.
- Verificaciones de navegador con base temporal: creación 201, recarga,
  selección, espacios inválidos, caída/reinicio real y recuperación, doble
  clic con un solo POST. Escritorio/móvil sin desbordamiento horizontal.
- Backend de M01 sin cambios. No se repitieron sus pruebas ya ejecutadas.
- Decisiones: proxy local de Vite; selección en memoria; refresco obligatorio
  tras error de lectura o escritura incierta; sin reintentos automáticos de POST.
- Límites y protocolo reproducible en `docs/evidence/M02.md`; ejecución Windows
  en `README.md`. No se ha probado en otros navegadores ni implementado M03.
- Demostración de esta sesión: frontend `http://127.0.0.1:5173` (PID 24452),
  backend `http://127.0.0.1:8765` (PID 23340), base temporal
  `%TEMP%/DuoStudy-M02-54bb8716-4ac8-4bc6-9f5f-626d1233f00d/duostudy.sqlite3`.
  Contiene únicamente Álgebra, Programación e Historia sintéticas. Estos PID
  son referencias de sesión; verificar el proceso antes de detenerlo más tarde.
- Siguiente paso: aceptación funcional del usuario de M02. Cambios locales
  sin commit; no publicar ni avanzar a M03.

## Refinamiento M02 — 2026-11-15

Aplicadas las ocho prioridades de la revisión en vivo: banner según estado,
acceso móvil al formulario, contraste/tipografía, selección solo en tarjeta
con anuncio accesible, sin flechas de selección, título Añadir asignatura,
distribución intermedia en una columna y microinteracciones con movimiento reducido.
Libro propio conservado, sin bibliotecas nuevas. Ficha actualizada antes del código.

Pruebas con base temporal nueva: creación 201, recarga, selección con Enter y ratón,
espacios inválidos, doble clic con un solo POST, caída real y recuperación con
alta posterior correctos. Revisados 320/390/690/768/1440 sin desbordamiento.
Compilación final correcta; evidencia y reproducción en `docs/evidence/M02.md`.
No se repitieron las pruebas backend ni instalación porque no cambian.

La demostración anterior de §Entrega M02 fue sustituida por esta sesión:
frontend `http://127.0.0.1:5173` PID 21000; backend puerto 8765 PID 23684;
base `%TEMP%/DuoStudy-M02-refinement-12040883-93be-408f-94a6-267a2068e318/duostudy.sqlite3`.
Contiene Álgebra, Programación e Historia sintéticas. Datos personales intactos.
M02 pendiente de aceptación, sin commit; siguiente paso: revisión del usuario.


## Cierre de M02 — 2026-11-15

El usuario confirma: «Acepto M02 y su refinamiento visual». M02 queda aceptado
y cerrado con la evidencia reproducible de `docs/evidence/M02.md`. Las notas
anteriores de aceptación pendiente describen el historial previo. El commit
de cierre contiene únicamente la pantalla M02 y su documentación.

## Inicio M03 — 2026-11-15

M02 cerrado en `7cd0e28`. Usuario autoriza exclusivamente creación y consulta
de temas por asignatura, apertura y vuelta al catálogo. Ficha preparada antes
del código. Stack existente, modelo/migración/API mínimos; pruebas con datos
temporales. M04 y funciones posteriores no autorizados.

## Entrega M03 — 2026-11-15

Temas implementados con tabla/migración mínima, consulta de asignatura y API
GET/POST de temas. Vista por hash con Abrir temas, nombre real, vuelta, estados,
validación y bloqueo de envío; libro/estética M02 conservados, sin dependencias nuevas.

Backend: suite completa inicial 41 correctas (8,23 s); revisión corrigió un
posible 500 por id fuera de rango SQLite y añadió tres regresiones. Pruebas
afectadas después: 15 correctas (0,86 s), 44 casos actuales. Persistencia HTTP
con cierre limpio entre PID 22952 y 14964 y temas separados. Compilación frontend
correcta (20 módulos, 365 ms). Resultados detallados en `docs/evidence/M03.md`.

Navegador: Álgebra/Vectores y Cálculo/Límites separados; recarga, reinicio,
espacios inválidos, doble clic con un POST, 404, caída/recuperación, teclado y
320/390/690/768/1440 px comprobados con datos temporales. Sin fallos pendientes
observados. Límites: Chromium/Windows, servidor de desarrollo, sin idempotencia
entre pestañas y sin guardar borradores al navegar. M04 no iniciado.

Demo actual sustituye M02: frontend `http://127.0.0.1:5173` PID 15180; backend
puerto 8765 PID 19412; base temporal
`%TEMP%/DuoStudy-M03-40e93340-46a7-4c29-8013-dfbf9e2506db/duostudy.sqlite3`.
Datos sintéticos únicamente. PID/rutas de sesión deben verificarse al retomarlos.
M03 pendiente de aceptación, cambios preparados sin commit; no publicar ni avanzar.

## Corrección posterior a revisión independiente de M03 — 2026-11-15

Rutas de catálogo, asignatura e inválidas diferenciadas; los id 0/texto/no
seguros muestran Dirección inválida sin llamar a la API. El 404 muestra una
vista propia, sin invitación a añadir, formulario ni reintento de conexión.
Vuelta al catálogo destacada; se conservan los reintentos de errores reales.
Sin backend/dependencias nuevos. Comprobados navegador, móvil y teclado,
recuperación de red emulada, navegación normal y build final (21 módulos, 368 ms).

La revisión independiente indicó TypeScript correcto pero pytest interrumpido
sin resultados; no es una prueba superada. No se ejecutó pytest nuevo en esta
corrección de frontend. La evidencia histórica se conserva por separado.

Demo nueva: backend PID 14272, frontend PID 28072, base temporal
`%TEMP%/DuoStudy-M03-routes-2476f10d-d5f8-4201-8bfe-9fd44ec8938d/duostudy.sqlite3`.
Mismos puertos locales 8765/5173, con Álgebra/Vectores sintéticos. Sustituye
la referencia anterior de sesión; M03 sigue sin aceptar ni confirmar en Git.

## Preparación para aceptación — mantenimiento documental de 2026-11-15 (histórico)

M01 cerrado en `5c0f161`; M02/refinamiento en `7cd0e28`. M03 implementado con
correcciones, pendiente de aceptación y sin commit. M04+ no autorizados. Se
actualizan resúmenes y se identifica el historial, sin cambiar implementación,
requisitos, dependencias ni cambios preparados de otros chats.

Guía concreta: `docs/acceptance/M03.md`. El usuario comunica una revisión previa
con 44 pruebas correctas en 5,69 s, persistencia entre procesos, TypeScript/Vite
y pip check correctos; no son ejecuciones de este mantenimiento. El intento
anterior interrumpido sigue sin resultado. Los registros no se fusionan.

Ejecutado durante aquel mantenimiento: 16 pruebas correctas (4,84 s), procesos temporales
27288 → 7220; build con TypeScript correcto (21 módulos, 152 ms); pip check sin
incompatibilidades declaradas. Inspeccionado código de rutas/estados, sin nueva
pasada visual. Arranque y migración explícita en base temporal nueva y GET
por proxy correctos (200, catálogo vacío). Evidencia en `docs/evidence/M03.md`.

Se conservó la demo anterior 5173/8765; sus escuchas actuales se observaron en
PID 28072 y 26888 (lanzador 14272). Nueva demo vacía para aceptación: frontend
`http://127.0.0.1:5273`, backend 8873, PID 25348 y 18180 (lanzador 25936), base
`%TEMP%/DuoStudy-M03-acceptance-89d84cba-d6a1-41e1-b67c-c304aef8e248/duostudy.sqlite3`.
Esa observación es previa a la interrupción por límite de uso. Al retomar,
ninguno de los cuatro puertos tenía escucha y el GET a 5273 fue rechazado.
Se reabrió solo la demo de aceptación conservando su misma base: ahora Vite
5273 PID 22248 y backend 8873 PID 5960 (lanzador 10744). Migración explícita
repetida y GET por proxy correctos: 200, catálogo vacío. 5173/8765 no se reinició.
Identidad y parada segura actuales están documentadas en evidencia/guía.

Siguiente paso único: esperar validación funcional del usuario. Este encargo
no acepta M03. **M03 pendiente de tu aceptación funcional; sin commit ni avance a M04.**

Revisión incremental posterior de documentación (2026-11-15): lo preparado
coincide con Git y la implementación inspeccionada. No se repiten suites ni
compilación. Demo 5273/8873 activa, GET por proxy 200 y catálogo vacío, sin
alterar procesos/datos. Guía completada con vigencia de sesión y repetición
sobre otra base temporal si ya se usó. Las 16 y 44 pruebas pertenecen a
registros anteriores, distintos del intento interrumpido. Esperar aceptación.

## Punto de control de la aceptación de M03 — 2026-11-20

- **Recuperación.** En `main`, HEAD `7cd0e28`, con M03 en el índice, en
  el árbol de trabajo y en archivos sin seguimiento. Los puertos históricos
  estaban libres. Se conservó el índice previo.
- **Verificación y corrección.** 44 pruebas de backend, integridad SQLite
  tras reinicio y `pip check` correctos. La revisión independiente detectó
  bajo contraste de foco. Se recuperó el azul de foco de M02 y se repitieron
  el build y los 12 pasos del guion en Chromium con `vite preview` y SQLite
  temporal. También se comprobó la latencia y un solo POST ante doble clic.
- **Resultado.** M03 aceptado por delegación el 2026-11-20. Demo nueva con
  catálogo vacío comprobada mediante proxy. La evidencia recoge los comandos,
  resultados y límites de navegador. M03 sigue sin commit y M04 por autorizar.
- **Próxima acción.** Resolver alcance de M04 y permiso de commit local según
  §8. Con autorización de M04, preparar su ficha antes de programar.

### Traspaso previo al cierre de M03 (histórico)

> Retoma DuoStudy en `main`. Lee `AGENTS.md`, `architecture_and_requirements.md`,
> `context.md`, `roadmap.md`, la ficha del módulo activo y la última evidencia
> de M03. Contrasta Git y conserva índice y cambios existentes. M03 fue aceptado
> por delegación el 2026-11-20, con HEAD aún en `7cd0e28`. Consulta las
> decisiones de §8 y aplica solo las autorizaciones expresas del usuario.
> Si se autoriza M04, prepara su ficha y verifica la entrega con datos
> sintéticos, PowerShell y navegador local. Registra el siguiente punto de
> control y reserva commits o publicación para los permisos expresos.

El usuario autorizó después el commit local exclusivo de la entrega M03.
