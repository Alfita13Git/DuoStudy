# DuoStudy — Roadmap por micro-módulos

Actualización 2026-11-12: preparación validada por el usuario. Implementación
autorizada exclusivamente para M01 con Python 3.12, FastAPI, SQLite,
SQLAlchemy, Alembic y pytest. M01 en curso; M02–M45 pendientes y no autorizados.
El resto de tecnologías y propuestas conserva su estado P.
Evidencia: `docs/preparation.md`. Ficha: `docs/modules/M01.md`.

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
| M04 | Ejercicios de texto | Añadir y abrir un ejercicio asociado a un tema. |
| M05 | Intento y borrador | Escribir una respuesta y distinguirla del progreso guardado. |
| M06 | Guardado manual | Guardar un intento y recuperarlo tras reiniciar. |
| M07 | Temporizador básico | Iniciar, detener y asociar tiempo a la sesión según R3. |
| M08 | Completar y valorar | Completar sin asignar dominio automáticamente; registrar autoevaluación con procedencia. |

Antes de M05–M08:
recuperar los textos originales relevantes de R3, R4 y R11–R12.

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

M37 puede adelantarse tras M01 como prueba independiente.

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

## 11. Primera ficha de implementación

ID: M01
Título: Perfil local y persistencia de asignaturas
Estado: en curso; autorizado, entrega aún no validada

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
código del módulo, prueba ejecutada y actualización del contexto.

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
