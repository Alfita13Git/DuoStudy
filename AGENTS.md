# DuoStudy — Instrucciones de trabajo

## Autoridad y contexto

- Leer `architecture_and_requirements.md`, `context.md` y `roadmap.md` antes de trabajar. Actualmente están en la raíz; no asumir que ya se trasladaron a `docs/`.
- Las instrucciones más recientes del usuario prevalecen. Conservar las instrucciones existentes al actualizar este archivo.
- Respetar los estados C (confirmado), H (histórico congelado), P (propuesta) y D (pendiente). No convertir propuestas en decisiones aprobadas ni inventar los textos originales de R1–R14. R6 está eliminado.
- El agente lleva el desarrollo y las comprobaciones. El usuario valida las decisiones de producto y cada entrega. Resolver decisiones técnicas rutinarias dentro del alcance autorizado y documentarlas; consultar cambios de producto o alcance.
- Encargo inicial: preparar sin implementar ni publicar. Actualización autorizada el 2026-11-12: preparación aprobada e implementación exclusiva de M01 con Python 3.12, FastAPI, SQLite, SQLAlchemy, Alembic y pytest. El resto de tecnologías conserva su estado P. La restricción inicial de no avanzar a M02 quedó sustituida por la autorización posterior: M01 aceptado y cerrado en `5c0f161`; M02 autorizado con React, TypeScript y Vite, retomado el 2026-11-15. Implementar solo pantalla de listado/creación/selección, estados y validación. No publicar, avanzar a M03 ni hacer commit de M02 hasta su aceptación.

## Entregas por micro-módulos

- Antes de programar, preparar o revisar `docs/modules/Mxx.md`: resultado, requisitos, archivos previstos, aceptación, pruebas, decisiones y exclusiones.
- Implementar solo el módulo autorizado. No crear por anticipado todos los módulos, tablas ni infraestructura del diseño.
- Ejecutar comprobaciones proporcionadas al riesgo. Para M01, comprobar API, persistencia tras reinicio, perfil local único e integridad ante entradas inválidas con una base temporal.
- Distinguir comprobaciones ejecutadas de pruebas previstas. No declarar implementado lo que solo está diseñado ni declarar validada una entrega sin la validación del usuario.
- Al entregar, actualizar ficha, `context.md` y `roadmap.md` con resultado observable, evidencia, limitaciones, decisiones y siguiente paso. Esperar la validación de la entrega antes de continuar con el siguiente módulo.
- Comunicar en español con resúmenes breves y comandos reproducibles.

## Límites de arquitectura y producto

- Alcance de M01 cerrado: un perfil local y creación/consulta de asignaturas mediante API, persistentes tras reiniciar. M01 no incluía frontend, cuentas públicas, IA, temporizador, rachas, tienda ni correo. M02 añade exclusivamente la pantalla de asignaturas autorizada.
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
- La carpeta de trabajo está bajo OneDrive. En M01 guardar la base viva por defecto en `%LOCALAPPDATA%/DuoStudy`, con ruta configurable para pruebas. Mantener los materiales personales en `data/`, excluida de Git, sin excluir indiscriminadamente extensiones como PDF. Las comprobaciones solo crean datos temporales; no mover materiales personales.
- No publicar, configurar remotos ni hacer push por iniciativa propia. Conservar cambios del usuario y evitar operaciones destructivas de Git.

## Cierre de M02

M02 y su refinamiento visual aceptados expresamente el 2026-11-15. Las
restricciones previas de aceptación pendiente quedan cumplidas; se autoriza
el commit exclusivo de esta entrega y su documentación.
