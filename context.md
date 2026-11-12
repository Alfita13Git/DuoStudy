# DuoStudy — Contexto de continuidad

Actualizado: 2026-11-12
Fase: especificación y preparación del MVP.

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

En este chat se han realizado:

- Elicitación de requisitos.
- Dos debates sobre rachas y objetivos.
- Aclaraciones posteriores del usuario.
- Una propuesta económica calculada.
- Una propuesta de arquitectura y roadmap.

No se ha escrito código de la aplicación en esta fase.
El 2026-11-12 se revisó la carpeta: solo contenía los tres documentos,
sin código ni repositorio Git. Se inicializó Git localmente en `main`.

Los precios, tecnologías y plantillas concretas propuestas
no deben tratarse como aprobados por el usuario.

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

## 5. Arquitectura: aprobación limitada a M01

[C, 2026-11-12] Para M01: Python 3.12, FastAPI, SQLite, SQLAlchemy,
Alembic y pytest. El resto de esta arquitectura sigue siendo P.

- React + TypeScript + Vite para la interfaz (P).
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

Primer módulo:
persistencia local de perfil y asignaturas, con operaciones de crear
y consultar, comprobando que sobreviven a un reinicio.

No introducir rachas, tienda, IA ni correo en ese primer módulo.

## 9. Protocolo de continuidad

Al terminar cada micro-módulo:

- Actualizar roadmap con estado y evidencia.
- Registrar decisiones relevantes.
- Indicar pruebas ejecutadas y limitaciones.
- Actualizar este archivo con el siguiente paso concreto.

No marcar funcionalidades como implementadas por haberlas diseñado.

## 10. Preparación local — 2026-11-12

El agente llevará el desarrollo y las comprobaciones; el usuario validará
las decisiones de producto y cada entrega. El encargo inicial se limitó a preparar, sin implementar ni publicar.
La aprobación posterior autoriza exclusivamente M01; no autoriza publicación.

Preparados `AGENTS.md`, `.gitignore`, `docs/preparation.md` y la ficha
propuesta `docs/modules/M01.md`. Los tres documentos originales siguen
en la raíz. No se han instalado dependencias ni creado código funcional.

Git 2.54.0.windows.1, Python 3.12.9 mediante `python`, Python 3.14.5
por defecto mediante `py`, Node.js v22.17.1 y npm 11.19.1 disponibles.
Se comprobó ejecución básica de Python/SQLite y Node.js.

No hay contradicciones funcionales que bloqueen el alcance de M01.
El desajuste de aprobación tecnológica se resolvió el 2026-11-12
con la autorización expresa del stack de M01, sin aprobar el resto del diseño. Los pendientes de módulos
posteriores no bloquean el catálogo inicial.

Preparación validada por el usuario el 2026-11-12. M01 autorizado y en curso;
su entrega deberá ser validada antes de avanzar. M02–M45 no están autorizados.
Los materiales personales se guardan en `data/`, excluida de Git.
La persistencia se comprobará cerrando un proceso y consultando desde otro.
