# DuoStudy — Arquitectura y requisitos

Fecha de consolidación original: 2026-11-09.
Estado revisado el 2026-11-21. M01 está aceptado y cerrado en `5c0f161`.
M02 y su refinamiento están cerrados en `7cd0e28`. M03 está cerrado en
`1a7cd37`. M04 y M05 se aceptaron por delegación.
M06 se aceptó por delegación conforme a la política de R4 para su alcance.
M07 se aceptó por delegación conforme al alcance de R3 confirmado para este módulo.
M08 se aceptó por delegación conforme al alcance acordado de R11 y R12a.
[Estado vigente](context.md)

La especificación global conserva sus estados C/H/P/D. M04–M08
reutilizan el stack existente para el alcance autorizado en sus fichas.

## 1. Autoridad y estados

- [C] Confirmado expresamente por el usuario.

- [H] Requisito previo congelado, conservado como resumen del historial.

- [P] Propuesta técnica o funcional pendiente de aprobación.

- [D] Decisión o detalle pendiente.

Las respuestas más recientes del usuario prevalecen sobre conclusiones
anteriores de los debates.

Los requisitos previos R1–R14 se conservan. Este documento no reproduce
sus textos originales completos, que deberán incorporarse antes de
declarar verificada su implementación.

La referencia a Duolingo orienta la experiencia visual y las rachas.
No incorpora automáticamente todas sus funciones ni sus precios.

## 2. Producto y alcance

DuoStudy es una aplicación web local para estudiar asignaturas mediante
problemas y exámenes largos, con apoyo de IA y motivación mediante
rachas, objetivos, gemas y protectores.

El núcleo debe permitir estudiar y conservar el progreso sin depender
de que una IA responda.

Uso inicial: una persona, en su ordenador.

Excepción al funcionamiento exclusivamente local:
los recordatorios por correo deben poder enviarse con la aplicación
cerrada y el ordenador apagado.

Quedan fuera del alcance actual:

- Publicación pública y colaboración multiusuario.

- Sincronización completa con móvil o iPad.

- Repaso espaciado y selección automática por relevancia.

- Porcentaje de recomendación y ajustes automáticos del estudio.

## 3. Requisitos funcionales previos

| ID | Estado | Alcance conservado |
|---|---|---|
| R1 | H | Analizar el enunciado de un ejercicio. |
| R2 | H | Trabajar exámenes por partes. |
| R3 | H | Utilizar un temporizador de estudio. |
| R4 | H | Guardar manualmente y gestionar el cierre. |
| R5 | H | Mantener una respuesta funcional ante fallos de IA. |
| R6 | H | Eliminado; no reutilizar este identificador. |
| R7 | H | Seleccionar el modelo de IA. |
| R8 | H | Trabajar con una sesión de ChatGPT; mecanismo pendiente. |
| R9 | H | Exportar e importar el progreso. |
| R10 | H | Disponer de distintos niveles de ayuda. |
| R11 | H | Diferenciar completar un ejercicio de dominarlo. |
| R12a | H | Identificar la procedencia de una corrección. |
| R12b | H | Vincular la referencia adjunta utilizada. |
| R13 | H | Admitir procedimientos alternativos; una diferencia con la referencia no implica error. |
| R14 | H | Gestionar material ilegible sin inventar su contenido. |

## 4. Asignaturas, estudio y progreso

### AS-01 [C] Estados de asignatura
El sistema debe permitir activar, desactivar, archivar y borrar asignaturas.

- Desactivar pausa su racha y la excluye de nuevos objetivos.

- Archivar añade su retirada del listado habitual.

- Ambas acciones conservan el historial.

- Borrar conserva el historial en estadísticas.

[D] Concretar qué contenido original se conserva al borrar:
nombre, materiales, respuestas y referencias.

### ES-01 [C] Actividades válidas
Para cumplir la racha diaria cuentan:

- Un ejercicio, aunque dure menos de cinco minutos.

- Un ejercicio dentro de un examen.

- Un examen completo.

- Una sesión de estudio manual con la aplicación de apoyo,
  de al menos cinco minutos.

- Preguntas o explicación durante al menos cinco minutos.

Las sesiones cortas no se suman para alcanzar ese mínimo de cinco minutos.

Esta prohibición no determina por sí misma cómo se suman minutos
en objetivos; cada plantilla debe definir su métrica.

### ES-02 [C] Repeticiones
Un nuevo intento de un ejercicio ya completado puede volver a contar
para rachas y objetivos.

Reabrir un intento previamente completado no equivale a realizar otro.

### ES-03 [C] Sesiones que cruzan medianoche
La sesión y sus minutos se atribuyen al día de inicio.

[D] Resolver el cierre provisional del día si una sesión iniciada antes
de medianoche alcanza el mínimo después del cierre. No decidir todavía
si corresponde aplazar o rectificar el consumo de un protector.

### ES-04 [C] Exámenes y objetivos
Una actividad puede contribuir a todos los objetivos que cumpla.

Finalizar un examen no vuelve a sumar, dentro del mismo objetivo,
las finalizaciones de ejercicios ya contabilizadas.

Sí puede satisfacer un objetivo independiente de completar exámenes.

## 5. Rachas

### RA-01 [C] Racha general diaria
Cuando se registre una actividad válida, el sistema debe cumplir
la racha general de su día de atribución.

Una actividad de cualquier asignatura es suficiente.

[P] Un único incremento del contador general por día acreditado.

### RA-02 [C] Racha semanal por asignatura
La racha comienza con el primer ejercicio de esa asignatura.

Cada ejercicio renueva el plazo hasta terminar el séptimo día
completo posterior.

Ejemplo:

- Ejercicio el lunes.

- Martes es el primer día completo posterior.

- El plazo termina al finalizar el lunes siguiente.

El contador muestra semanas consecutivas mantenidas.
Las semanas salvadas mediante protección conservan el contador
sin aumentarlo.

[P] Evaluar el incremento en bloques de siete días desde el inicio
de la racha, diferenciándolos del plazo móvil desde el último ejercicio.

[D] Formalizar cómo se evalúa un bloque parcialmente protegido
o pausado antes de implementar el contador.

### RA-03 [C] Semana perfecta
En bloques de siete días desde el inicio, se debe premiar:

- Cumplimiento real de la racha diaria los siete días.

- Conservación de todas las asignaturas sin necesitar protección.

Tener una protección comprada o activa no impide la semana perfecta:
lo que la impide es necesitarla por incumplimiento.

[D] Definir qué asignaturas participan si se activan, desactivan,
archivan o pausan a mitad del bloque.

### RA-04 [C] Perfil e historial visual
El perfil debe distinguir:

- Actividad realizada.

- Protección efectivamente utilizada.

- Pérdida de racha.

- Semana perfecta.

Debe mostrar la racha general y las rachas por asignatura.

[P] Representar por separado “protección disponible/activa”
y “protección utilizada”, para no confundir ambas situaciones.

### RA-05 [C] Pausas
La pausa puede ser general o por asignatura.

Debe:

- Conservar el contador y el tiempo restante.

- Detener el consumo de protectores.

- Evitar aumentar la racha durante la pausa.

- Conservar la duración restante de protecciones semanales afectadas.

- Reanudar desde ese estado.

Durante una pausa general los objetivos siguen renovándose.

[D] Precisar el efecto de una pausa individual sobre una protección
global que también cubre otras asignaturas.

## 6. Protectores

### PR-01 [C] Productos diferenciados

| Producto | Cobertura | Uso |
|---|---|---|
| Diario general | Un día incumplido de la racha general | Automático si corresponde |
| Diario de asignatura | Un día que necesita protección en esa asignatura | Automático si corresponde |
| Semanal individual | Una semana de cobertura para una asignatura | Activación manual |
| Semanal global | Una semana de cobertura de todas las asignaturas y la general | Activación manual |

Se pueden comprar y almacenar múltiples unidades.

La compra no obliga a activar inmediatamente un protector semanal.
Esta decisión sustituye la propuesta anterior de activación inmediata.

No se activa otra protección semanal del mismo tipo y alcance
mientras ya exista una activa.

### PR-02 [C] Prioridad
Para una racha de asignatura:

1. Semanal global.
2. Semanal individual.
3. Diario de esa asignatura.
4. Pérdida de racha si no hay cobertura.

Para la racha general:

1. Semanal global.
2. Diario general.
3. Pérdida de racha si no hay cobertura.

El semanal individual no protege la racha general.

### PR-03 [C] Solapamiento
Mientras una semanal global esté activa, la semanal individual
se congela y conserva su duración restante.

### PR-04 [C] Fin de una protección semanal
Al terminar una protección semanal:

- Si el plazo ordinario sigue vigente, no se consume un diario.

- Si la racha necesita protección, se consume un diario correspondiente.

- Cada día posterior incumplido requiere otro diario, salvo que se
  active una protección semanal aplicable.

- Si no existe cobertura, se pierde esa racha.

Realizar un ejercicio durante la protección renueva el plazo ordinario.

La protección, por sí sola, no equivale a realizar un ejercicio.

### PR-05 [C] Periodos distintos y reaperturas
Dos días incumplidos pueden consumir dos protectores.

Reabrir la aplicación no crea un incumplimiento adicional.
Un mismo vencimiento ya resuelto no debe cobrarse nuevamente.

### PR-06 [C] Estimación
El sistema debe mostrar, suponiendo que no haya más actividad:

- Protectores que se gastarían al finalizar el día.

- Desglose general y por asignatura.

- Rachas que se perderían por falta de cobertura.

La estimación se actualiza al:

- Registrar actividad.

- Activar o finalizar una protección.

- Cambiar el día.

- Cambiar un estado relevante de pausa o asignatura.

## 7. Objetivos y recompensas

### OB-01 [C] Cantidad y estructura

- Tres objetivos diarios.

- Tres semanales.

- Semanales seleccionados de una batería de diez tipos.

- Ordenados del más fácil o rápido al más exigente.

- Los semanales deben poder completarse en un solo día.

Modelos diarios:

1. Actividad válida para la racha.
2. Minutos de trabajo en una asignatura.
3. Ejercicios de un tipo concreto.

Los periodos semanales se organizan en bloques de siete días
desde que se empieza.

### OB-02 [C] Sustituciones

- Una sustitución diaria por día.

- Tres sustituciones semanales por semana.

- Solo se sustituye un objetivo individual.

- El nuevo objetivo comienza al 0 %.

- Solo admite actividad posterior a su sustitución.

- Los demás objetivos conservan el progreso.

- Un objetivo recompensado no puede sustituirse.

- Cancelar o fallar no consume cuota ni altera progreso.

### OB-03 [C] Recompensas
Debe existir:

- Recompensa por objetivo.

- Recompensa conjunta por completar todos los del periodo.

- Recompensa alta por semana perfecta.

- Recompensas de inicio de sesión.

- Cofres automáticos diarios.

- Logros y subidas de nivel.

- Tienda de protectores con gemas.

[P] Cada concesión se registra una sola vez por su causa.

[D] Determinar si la concesión es automática o requiere reclamarla,
y si un objetivo completado pero aún no recompensado puede sustituirse.

### OB-04 [P] Economía inicial
Los valores siguientes NO han sido aprobados como precios definitivos.

Diarios:

- Objetivos: 10, 20 y 30 gemas.

- Bonus conjunto: 20.

- Cofre: 5/10/15 con probabilidades 25/50/25 %.

- Ingreso medio con todos los diarios: 90 gemas.

Semanales:

- Objetivos: 40, 70 y 100.

- Bonus conjunto: 50.

- Inicio de sesión: 20.

- Semana perfecta: 300.

Semana completa y perfecta:

- Media: 1.210 gemas.

- Rango por cofres: 1.175–1.245.

- Excluye niveles y logros.

Precios propuestos:

- Diario general: 150.

- Diario de asignatura: 60.

- Semanal individual: 360.

- Semanal global: 2.250 como referencia para cinco asignaturas.

Sensibilidad propuesta:
P_global = 5 × (150 + 60 × N).

Esta fórmula es una referencia de equilibrio, no una regla aprobada
de recalcular precios al activar o desactivar asignaturas.

La comparación de siete diarios por asignatura representa un máximo:
el consumo real depende de sus últimos ejercicios.

Propuesta de niveles:

- 1 XP por minuto registrado.

- Nivel cada 300 XP; recompensa de 50 gemas.

- Hasta 120 XP diarios.

- Los minutos adicionales siguen contando para objetivos.

Propuesta de logros:

- 10/50/100/250 ejercicios: 25/50/75/100 gemas, una vez por hito.

### OB-05 [P] Batería semanal propuesta
Fáciles:

- Completar cinco ejercicios.

- Acumular 45 minutos.

- Completar tres ejercicios de un tipo.

Medios:

- Completar diez ejercicios.

- Acumular 90 minutos en una asignatura.

- Completar tres ejercicios en cada una de dos asignaturas.

- Completar un examen de al menos tres ejercicios.

Exigentes:

- Completar veinte ejercicios.

- Acumular 150 minutos.

- Completar dos exámenes de al menos tres ejercicios cada uno.

Seleccionar una plantilla por nivel y ajustar su viabilidad
a los materiales y asignaturas disponibles.

## 8. Notificaciones

### NO-01 [C] Correo
El sistema debe enviar un aviso una hora antes de:

- Necesitar consumir un protector.

- Perder una racha por falta de protección.

Debe identificar la racha, el vencimiento y el consumo previsto.

Los correos deben funcionar con la aplicación cerrada
y el ordenador apagado.

Los avisos pendientes se actualizan o cancelan al cambiar
la actividad o la cobertura. Se evitan duplicados.

### NO-02 [P] Funcionamiento externo
Mantener fuera del ordenador únicamente la información necesaria
para planificar avisos: identificadores, vencimientos, cobertura,
correo y revisión del estado.

Si no hay conexión, el servicio solo conoce el último estado comunicado.
La aplicación debe mostrar cuándo se actualizaron los avisos.

[D] Fijar tolerancia respecto a la hora prevista y comportamiento
ante datos desactualizados o una sesión pendiente de finalizar.

## 9. Requisitos no funcionales

| ID | Estado | Requisito |
|---|---|---|
| RNF-01 | C | Núcleo de estudio de uso local. |
| RNF-02 | C | Objetivo de coste cero para las notificaciones, sujeto a cuotas externas. |
| RNF-03 | P | Un desarrollador puede ejecutar y mantener el proyecto sin infraestructura compleja. |
| RNF-04 | P | Guardado transaccional de cambios relacionados para evitar estados parciales. |
| RNF-05 | P | Fechas reproducibles mediante reloj sustituible en pruebas. |
| RNF-06 | P | Zona horaria explícita; propuesta inicial Europe/Madrid. |
| RNF-07 | P | Credenciales únicamente en configuración protegida del backend. |
| RNF-08 | P | Servicio local limitado a la interfaz de loopback. |
| RNF-09 | P | Exportaciones versionadas e importaciones validadas antes de sustituir datos. |
| RNF-10 | P | Estados de carga, fallo, vacío y guardado identificables en la interfaz. |
| RNF-11 | P | Navegación por teclado y estados que no dependan únicamente del color. |
| RNF-12 | P | Pruebas de límites temporales, duplicados y recuperación de persistencia. |

No se fijan tiempos de respuesta o disponibilidad que aún no se hayan medido.

## 10. Arquitectura propuesta

Estado general: P. Excepción [C, 2026-11-12]: el usuario aprueba para M01
Python 3.12, FastAPI, SQLite, SQLAlchemy, Alembic y pytest. Esta aprobación
no aprobó por sí sola frontend, IA ni correo. Autorización posterior [C]:
React + TypeScript + Vite para M02, retomado el 2026-11-15. M03 autorizado
posteriormente con este frontend y el backend/persistencia/migraciones/pruebas
ya aprobados; limitado a temas por asignatura.

Autorización del 2026-11-20 para M04 y M05. Se reutiliza el stack para los
ejercicios de texto y el borrador de respuesta en memoria. Su implantación
concreta figura en las [fichas de M04](docs/modules/M04.md) y
[M05](docs/modules/M05.md). Los modelos de guardado y progreso siguen en P.

Arquitectura: monolito modular local.

- Frontend de M02/M03 [C]: React + TypeScript + Vite.

- Backend de M01, reutilizado en M03 [C]: Python 3.12 + FastAPI.

- Persistencia de M01/M03 [C]: SQLite.

- Acceso a datos y migraciones de M01/M03 [C]: SQLAlchemy + Alembic.

- Pruebas de backend M01/M03 [C]: pytest. Comprobaciones de navegador
  autorizadas para M02/M03; infraestructura o recorridos de módulos futuros: P.

- Correo externo: adaptador sustituible; Google Apps Script
  es candidato, pendiente de una prueba de concepto.

El frontend consulta al backend.
El backend concentra las reglas de negocio y la persistencia.
El servicio externo envía avisos a partir de un estado comunicado.

No duplicar el motor de rachas en frontend y backend.
El servicio de correo tampoco debe convertirse en una segunda
fuente independiente del saldo de protectores.

Separación de módulos:

- Catálogo académico.

- Materiales.

- Estudio e intentos.

- IA.

- Progreso y guardado.

- Rachas y protectores.

- Objetivos y economía.

- Notificaciones.

- Exportación e importación.

### Completitud y autoevaluación

[C, 2026-11-21, alcance M08] Se puede marcar un ejercicio como completado
manualmente incluso sin respuesta guardada. La valoración del dominio
empieza en «Sin valorar» y permite «Lo domino» o «Aún no lo domino».
Completar conserva la valoración. Se muestra la procedencia «Autoevaluación»
para la valoración elegida. Por ejercicio se conservan independientemente
la completitud, la valoración, la respuesta, el borrador y el tiempo.
R12a en M08 identifica solo la autoevaluación. R12b sigue pendiente para
correcciones con referencias adjuntas y D11 para eventos automáticos.
[Ficha de M08](docs/modules/M08.md)

### Cronómetro de estudio

[C, 2026-11-21, alcance M07] El cronómetro opcional del ejercicio abierto
permite iniciar, pausar y reanudar el tiempo de su sesión. Al recargar o
reabrir, también tras un cierre inesperado, recupera el último acumulado
conservado y queda pausado. Excluye el tiempo fuera de la app. Guardar
sigue siendo la acción que confirma la respuesta. D11 sigue pendiente.
[Ficha de M07](docs/modules/M07.md)

### Guardado manual
Separar borrador de progreso confirmado.

[C, 2026-11-21, alcance M06] Conservar automáticamente un borrador
recuperable por ejercicio. Mostrarlo como borrador y recuperar la última
copia disponible tras cerrar normalmente, recargar o sufrir un fallo.
Solo pulsar Guardar confirma la respuesta y reemplaza la versión anterior.
[Ficha de M06](docs/modules/M06.md)

[P] Al guardar un estudio, confirmar conjuntamente intento,
actividad y efectos derivados.

[D] Recuperar el texto histórico completo de R4. D11 se resolverá en los
módulos que generen eventos automáticos, según la decisión del 2026-11-21.

### Integración de IA
Definir una interfaz de proveedor independiente del estudio.

R8 no autoriza asumir que una suscripción de ChatGPT proporciona
una API gratuita ni acceso programático a su sesión.

[D] Elegir un mecanismo admitido: intercambio manual, API u otra
integración expresamente disponible. Evaluar costes por separado.

## 11. Modelo de datos inicial propuesto

Modelo lógico; no es SQL ejecutable.
PK = clave primaria; FK = clave ajena.

### Primera fase: catálogo y estudio

| Tabla | Campos principales |
|---|---|
| usuarios | id PK, nombre, email opcional, zona_horaria, inicio_bloque_semanal, creado_en |
| asignaturas | id PK, usuario_id FK, nombre, estado, archivada_en, borrada_en |
| temas | id PK, asignatura_id FK, nombre, orden |
| lecciones | id PK, tema_id FK, titulo, descripcion, orden |
| materiales | id PK, asignatura_id FK, ruta_local, tipo, version, huella |
| ejercicios | id PK, tema_id FK, leccion_id FK opcional, titulo, enunciado, tipo, material_id FK opcional, referencia_origen |
| examenes | id PK, asignatura_id FK, titulo, material_id FK opcional |
| examen_ejercicios | examen_id FK, ejercicio_id FK, orden; PK compuesta |
| sesiones | id PK, usuario_id FK, asignatura_id FK, tipo, inicio, fin, duracion, fecha_atribucion, estado |
| intentos | id PK, ejercicio_id FK, sesion_id FK, respuesta, estado, completado_en |
| progreso | id PK, usuario_id FK, ejercicio_id FK, ultimo_intento_id FK, completado, dominio_declarado opcional |
| valoraciones | id PK, intento_id FK, procedencia, resultado, explicacion, material_referencia_id FK opcional, version_referencia |
| guardados | id PK, usuario_id FK, revision, guardado_en |
| actividades | id PK, usuario_id FK, sesion_id FK, intento_id FK opcional, tipo, fecha_atribucion, minutos, guardado_id FK, clave_unica |

Notas:

- Un ejercicio completado no implica dominio.

- Una valoración registra su procedencia.

- Un nuevo intento tiene identidad propia.

- “Lección” es un agrupador propuesto; no supone cursos
  prefabricados ni generación automática de un temario.

- Los metadatos de materiales van en SQLite; sus archivos,
  en el directorio local de datos.

### Fases posteriores: motivación y correo

| Tabla | Campos principales |
|---|---|
| rachas | id PK, usuario_id FK, alcance, asignatura_id FK opcional, contador, inicio, ultimo_ejercicio_en, vencimiento, estado |
| bloques_racha | id PK, racha_id FK, inicio, fin, estado, incremento_aplicado |
| pausas | id PK, usuario_id FK, asignatura_id FK opcional, inicio, fin, tiempo_restante |
| productos_proteccion | id PK, tipo, alcance, duracion, precio, version_precio |
| inventario_protecciones | id PK, usuario_id FK, producto_id FK, asignatura_id FK opcional, unidades |
| protecciones_activadas | id PK, inventario_id FK, inicio, fin_previsto, tiempo_restante, estado |
| vencimientos | id PK, racha_id FK, instante, fecha_incumplimiento, resultado, clave_unica |
| consumos_proteccion | id PK, vencimiento_id FK, inventario_id FK, unidades, registrado_en |
| periodos_objetivos | id PK, usuario_id FK, tipo, inicio, fin, cambios_consumidos |
| plantillas_objetivo | id PK, codigo, nivel, metrica, parametros, recompensa, version |
| objetivos | id PK, periodo_id FK, plantilla_id FK, asignatura_id FK opcional, parametros, progreso, creado_en, sustituido_en, recompensado_en |
| aportes_objetivo | id PK, objetivo_id FK, actividad_id FK, cantidad, clave_unica |
| movimientos_gemas | id PK, usuario_id FK, cantidad, motivo, referencia, fecha, clave_unica |
| logros | id PK, codigo, criterio, recompensa, version |
| logros_obtenidos | usuario_id FK, logro_id FK, obtenido_en; PK compuesta |
| notificaciones | id PK, usuario_id FK, racha_id FK, vencimiento_id FK opcional, enviar_en, revision_estado, estado, clave_unica |
| envios_pendientes | id PK, notificacion_id FK, revision, intentos_envio, ultimo_error, confirmado_en |

Reglas de integridad propuestas:

- Un consumo por vencimiento; nuevos días generan nuevos vencimientos.

- Una concesión de gemas por causa y periodo.

- Un aporte por finalización y objetivo.

- No sumar otra vez los ejercicios al completar su examen.

- Saldo de gemas derivado del registro de movimientos.

- Mantener el historial estadístico al borrar una asignatura.

- Impedir referencias cruzadas entre usuarios.

- Activar y comprobar las restricciones FK de SQLite.

- No crear todas las tablas en el primer micro-módulo.

## 12. Estructura de carpetas propuesta

```text
duostudy/
  docs/
    architecture_and_requirements.md
    context.md
    roadmap.md
    modules/
    decisions/
  backend/
    app/
      main.py
      core/
      db/
      modules/
        catalog/
        materials/
        study/
        ai/
        progress/
        streaks/
        goals/
        economy/
        notifications/
        portability/
    migrations/
    tests/
      unit/
      integration/
  frontend/
    src/
      app/
      shared/
      features/
        catalog/
        study/
        progress/
        streaks/
        goals/
        shop/
        profile/
    tests/
  services/
    mail_scheduler/
  data/
    materials/
    exports/
  scripts/
  .env.example
  .gitignore
  README.md
```

Los tres documentos originales permanecen en la raíz. La estructura anterior
es una propuesta para el conjunto, no una orden de crear todos los módulos.
Los materiales personales se guardan en `data/`, excluida de Git; no se
excluyen extensiones documentales de forma indiscriminada. Para M01, la base
viva se ubicará por defecto fuera de OneDrive, en `%LOCALAPPDATA%/DuoStudy`,
con ruta configurable. La base de datos y las credenciales se excluyen de Git.

## 13. Verificaciones esenciales

- Ejercicio de dos minutos cumple el día.

- Dos sesiones distintas de tres minutos no cumplen el mínimo manual.

- Un ejercicio del lunes renueva hasta finalizar el lunes siguiente.

- Dos días incumplidos consumen dos diarios.

- Reabrir dos veces no duplica el consumo del mismo día.

- Una semanal aplicable evita consumir diarios.

- Estudiar durante una semanal puede permitir una semana perfecta.

- Al terminar la semanal no se cobra si aún queda plazo ordinario.

- La individual conserva su duración durante la global.

- Sustituir al 30 % reinicia solo ese objetivo.

- Una sustitución fallida conserva cuota y progreso.

- Un intento nuevo repetido cuenta; reabrir el mismo no.

- Completar un examen no duplica aportes de sus ejercicios.

- Una sesión cruzada se atribuye a su día de inicio.

- Los correos se envían sin el ordenador local encendido.

- Un estado posterior invalida avisos pendientes anteriores.

- Fallar la IA no impide guardar ni continuar estudiando.

## 14. Pendientes antes de los módulos afectados

- D01. Recuperar los textos completos originales de R1–R14.

- D02. Resolver sesión cruzada, cierre diario y eventual rectificación.

- D03. Precisar incremento de semanas y bloques parcialmente protegidos.

- D04. Definir participantes de una semana perfecta al cambiar asignaturas.

- D05. Concretar pausas individuales sobre protecciones globales.

- D06. Aprobar o ajustar economía, catálogo y política de precios.

- D07. Definir concesión/reclamación de recompensas.

- D08. Elegir integración admitida con IA/ChatGPT.

- D09. Definir tolerancia y actualización externa de los correos.

- D10. Concretar conservación de contenido al borrar asignaturas.

- D11. Conciliar guardado manual y persistencia de eventos automáticos.

- D12. Precisar inicio del primer bloque semanal y duración exacta
  de protecciones activadas a mitad del día.

Estos pendientes no bloquean el catálogo inicial de asignaturas.

## 15. Referencias técnicas

- https://fastapi.tiangolo.com/

- https://vite.dev/guide/

- https://www.sqlite.org/whentouse.html

- https://developers.google.com/apps-script/guides/triggers/installable
