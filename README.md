# DuoStudy — Asignaturas, temas y ejercicios

Backend local para un único perfil y creación/listado de asignaturas.
M01 aceptado y cerrado en `5c0f161` el 2026-11-12. Evidencia reproducible
en [docs/evidence/M01.md](docs/evidence/M01.md).
La preparación y el stack de M01 fueron aprobados el 2026-11-12.
M02 añade una pantalla en español para crear, listar y seleccionar asignaturas.
M02 y refinamiento aceptados y cerrados en `7cd0e28` el 2026-11-15.
M03 permite crear y consultar temas por asignatura. Quedó aceptado por
delegación y cerrado en `1a7cd37`. M04 añade ejercicios de texto por tema.
M05 añade el editor de borrador. M06 conserva su última copia y confirma
la respuesta al pulsar **Guardar**. M07 añade un cronómetro opcional por
ejercicio. M08 permite completar y autoevaluar un ejercicio por separado.
M04–M08 se aceptaron por delegación.

El recorrido de aceptación se puede reproducir con el arranque aislado, la
parada y el reinicio descritos en la [guía de M03](docs/acceptance/M03.md).

## Continuar en Codex Cloud

Consulta el [estado y la próxima tarea](context.md) y la
[guía de Codex Cloud](docs/codex-cloud.md) para arrancar desde GitHub y
ejecutar las comprobaciones en Linux.

## Ejecutar en Windows / PowerShell

Requisitos comprobados: Node **22.17.1**, npm **11.19.1** y el backend preparado
según las instrucciones de este documento. `frontend/.node-version` fija la
versión usada. No se requiere instalar paquetes globalmente.

Para una demostración con **datos temporales**, abrir dos terminales desde
la raíz del proyecto. Primera terminal:

```powershell
$env:DUOSTUDY_DB_PATH = Join-Path $env:TEMP ('DuoStudy-local-' + [guid]::NewGuid().ToString() + '\duostudy.sqlite3')
Set-Location .\backend
& .\.venv\Scripts\python.exe -m app.migrate
& .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8765
```

Segunda terminal:

```powershell
Set-Location .\frontend
node --version
npm ci
$env:DUOSTUDY_API_TARGET = 'http://127.0.0.1:8765'
npm run dev
```

Para trabajar con adjuntos, usa el lanzador HTTPS de origen único. Se
requiere una identidad TLS de DuoStudy válida para `127.0.0.1` y de
confianza para Chrome o Edge en la cuenta Windows que ejecuta la app.
Configura las rutas absolutas `DUOSTUDY_TLS_CERT` y `DUOSTUDY_TLS_KEY`
con el certificado y su clave privada en PEM. La clave debe quedar en
una carpeta privada fuera del frontend. La vista previa del panel y
las pruebas de navegador también usan `DUOSTUDY_TLS_CA`, el certificado
público que valida el origen. El lanzador no instala certificados.
El panel y el lanzador habitual publican el frontend compilado de
`frontend/dist`. El arranque HTTPS exige que los directorios de
adjuntos, incluidos los antiguos que pueda recuperar, queden fuera
del árbol publicado. La raíz personalizada se usa en las pruebas
aisladas.

```powershell
npm --prefix frontend run build
Set-Location ./backend
& ./.venv/Scripts/python.exe -m app.migrate
& ./.venv/Scripts/python.exe -m app.serve_local
```

Abre `https://127.0.0.1:8000/` con el fragmento `#material-session=…`
que muestra el arranque interactivo. El navegador debe validar el
certificado antes de cargar la página. El frontend retira el fragmento y
usa esa sesión únicamente en HTTPS. El modo HTTP de desarrollo sirve
para el resto del flujo de estudio.

El formulario crea asignaturas mediante la API. Al pulsar una tarjeta, la
asignatura queda seleccionada. La selección es temporal
y se restablece al recargar, mientras que las asignaturas siguen en SQLite.
Los nombres se recortan y no pueden quedar vacíos ni contener un carácter nulo.
La API conserva la validación definitiva y permite nombres repetidos.

Para ver los temas, usar **Abrir temas** debajo de la tarjeta. Es una acción
separada de seleccionarla. La vista muestra el nombre real de la asignatura,
sus temas y el formulario **Añadir tema**; **Volver a asignaturas** regresa a la
colección. En móvil hay un acceso al formulario desde la cabecera de temas.
Los enlaces funcionan también con Tab y Enter. La dirección
`#asignaturas/1`, por ejemplo, permite recargar la misma asignatura.
El catálogo usa `#asignaturas` o una dirección sin hash. Una ruta mal formada
(0, texto o un identificador que JavaScript no represente exactamente) muestra
**Dirección inválida**. Una ruta válida sin asignatura muestra **Asignatura no
encontrada**. Ambas ofrecen volver al catálogo; los reintentos de conexión se
mantienen para fallos recuperables, sin mostrar el formulario en un 404.

Si ya se usó una versión anterior, detener el backend y ejecutar de nuevo
`python -m app.migrate` con el intérprete del entorno y la misma ruta de
base antes de arrancarlo. `0002_temas` añade temas, `0003_ejercicios` añade
ejercicios por tema, `0004_respuestas` añade las respuestas y borradores,
`0005_sesiones_ejercicio` añade el tiempo de sesión y
`0006_progreso_ejercicio` añade completitud y autoevaluación.
Las revisiones preservan los datos existentes.
La aplicación requiere este paso explícito antes de arrancar.

Ante un fallo de conexión se conserva el texto del formulario y el último
listado conocido. Reintentar la lectura antes de crear otra asignatura. Si
una escritura pierde la respuesta, comprobar el listado antes de repetirla.
No se reintentan escrituras automáticamente.

Para comprobar la compilación, desde `frontend`:

```powershell
npm run build
npm run preview
```

La compilación ejecuta TypeScript en modo estricto y Vite. La vista previa
está en [http://127.0.0.1:4173](http://127.0.0.1:4173) y también necesita el
backend. `DUOSTUDY_API_TARGET` se establece en la terminal que arranca Vite;
su valor predeterminado es `http://127.0.0.1:8000`. Se puede configurar en
`frontend/.env.local` copiando `.env.example`. Los proxies de desarrollo y
vista previa envían `/api/*` a las rutas correspondientes del backend.
Un alojamiento estático de `dist/` necesitaría su propio proxy; no se incluye
publicación ni configuración de producción en el alcance local vigente.

Detener cada servidor con `Ctrl+C`. Conservar `DUOSTUDY_DB_PATH` en la primera
terminal permite reiniciar sobre la misma base temporal. Para usar después
la base personal predeterminada, abrir una terminal nueva sin esa variable.
No iniciar una segunda demostración en los mismos puertos mientras siga activa.

Evidencia y protocolo de navegador: [docs/evidence/M02.md](docs/evidence/M02.md).
Temas y pruebas de M03: [docs/evidence/M03.md](docs/evidence/M03.md).

## Ejercicios y borrador

En una asignatura, elige **Abrir temas** y después **Abrir ejercicios** en
uno de sus temas. Crea un ejercicio con título y enunciado. Abre el enlace
del ejercicio para leer su enunciado o escribir en **Tu respuesta**.
El editor conserva automáticamente una copia por ejercicio. Cuando indica
**Borrador recuperable**, esa copia se puede recuperar al recargar o reabrir
la aplicación. La sección **Respuesta confirmada** muestra la última versión
guardada explícitamente. Pulsa **Guardar** para reemplazarla por el texto
actual del editor.
[Contrato de M04](docs/modules/M04.md) · [Política y pruebas de M06](docs/modules/M06.md)

En el detalle, usa **Iniciar** para contar tiempo, **Pausar** para detenerlo
y **Reanudar** para seguir desde el acumulado. **Tiempo guardado** indica
el último punto recuperable. Al volver al ejercicio o reabrir la app, el
cronómetro aparece pausado. Los controles del cronómetro solo cambian
el tiempo de sesión. [Alcance y pruebas de M07](docs/modules/M07.md)

En **Progreso del ejercicio**, pulsa **Marcar como completado** aunque
hayas resuelto el ejercicio en papel. El dominio empieza **Sin valorar**
y puedes elegir **Lo domino** o **Aún no lo domino**. La valoración muestra
la procedencia **Autoevaluación**. Completar y valorar preservan el
borrador, la respuesta confirmada y el tiempo. [Alcance y pruebas de M08](docs/modules/M08.md)

## Contrato de M03

| Operación | Respuesta correcta |
|---|---|
| `GET /asignaturas/{id}` | 200, `{id,nombre}` del perfil local. |
| `GET /asignaturas/{id}/temas` | 200, lista de `{id,asignatura_id,nombre}` ordenada por id; `[]` si existe sin temas. |
| `POST /asignaturas/{id}/temas` con `{"nombre":"Vectores"}` | 201, objeto creado, después del commit de su transacción SQLite. |

Una asignatura inexistente devuelve 404 sin crear datos. La API devuelve 422
si el identificador no se interpreta como entero en `1..2**63−1`, o si el
cuerpo incluye un nombre inválido o campos extra. Variantes como `01`, `+1`
y `1.0` se interpretan como el identificador 1. El navegador usa la forma
decimal canónica en el hash.
La validación de nombres es la misma que M01: texto estricto recortado, no
vacío, sin carácter nulo; admite acentos y nombres repetidos. El cliente no
puede fijar `asignatura_id` en el cuerpo: la ruta y el backend determinan la
relación. La FK es obligatoria. Sin edición, borrado, orden editable ni ejercicios.

Para probar la API por PowerShell, con la demo temporal arrancada y una
asignatura creada (usar su id real):

```powershell
$subjectId = 1
$topicUri = "http://127.0.0.1:8765/asignaturas/$subjectId/temas"
$topicJson = @{ nombre = 'Vectores' } | ConvertTo-Json -Compress
Invoke-RestMethod -Method Post -Uri $topicUri -ContentType 'application/json; charset=utf-8' -Body ([System.Text.Encoding]::UTF8.GetBytes($topicJson))
Invoke-RestMethod -Uri $topicUri | ConvertTo-Json
```

Cada POST válido añade un registro. Para comprobar persistencia, repetir solo
GET tras reiniciar el backend sobre el mismo DUOSTUDY_DB_PATH.

## Preparar el entorno en Windows / PowerShell

Desde la raíz del proyecto:

```powershell
py -3.12 -m venv backend/.venv
& .\backend\.venv\Scripts\python.exe --version
& .\backend\.venv\Scripts\python.exe -m pip install -r .\backend\requirements.lock
& .\backend\.venv\Scripts\python.exe -m pip check
```

Entorno comprobado: Windows, Python 3.12.9. No se requiere activar el entorno,
cambiar la política de PowerShell ni instalar paquetes globalmente.
`requirements.in` declara las dependencias directas; `requirements.lock`
fija las versiones directas y transitivas comprobadas en Windows.
Si el entorno del proyecto ya existe, basta con instalar el archivo de bloqueo.

## Migrar y arrancar

Desde la raíz, abrir una terminal para el servidor:

```powershell
Set-Location .\backend
& .\.venv\Scripts\python.exe -m app.migrate
& .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

La migración crea `%LOCALAPPDATA%\DuoStudy\duostudy.sqlite3` y sus directorios
si no existen. Se puede repetir sin borrar datos ni duplicar el perfil.
La aplicación exige la revisión actual y un perfil `id=1`; no migra ni crea
tablas durante el arranque. Para detener el servidor, pulsar `Ctrl+C`.

La base viva queda fuera de OneDrive. Para usar otra base, antes de migrar
y arrancar establecer una ruta absoluta en **esa misma terminal**:

```powershell
$env:DUOSTUDY_DB_PATH = Join-Path $env:TEMP ('DuoStudy-manual-' + [guid]::NewGuid().ToString() + '\duostudy.sqlite3')
```

Conservar ese valor para comprobar un reinicio sobre la misma base.
La variable afecta a la migración y al backend; una ruta relativa o vacía
produce un error. `.env.example` documenta la configuración: la aplicación
no carga archivos `.env` automáticamente. Sin la variable se usa la ruta
de `%LOCALAPPDATA%` indicada arriba.

Los materiales personales deben guardarse en `data/`, excluida de Git.
No hay carga ni gestión de materiales en M01. No se excluyen todos los PDF:
la exclusión depende de la carpeta, no de la extensión.

## Comprobar la API

En una segunda terminal PowerShell, con el servidor arrancado:

```powershell
$uri = 'http://127.0.0.1:8000/asignaturas'
$json = @{ nombre = 'Álgebra' } | ConvertTo-Json -Compress
$creada = Invoke-RestMethod -Method Post -Uri $uri -ContentType 'application/json; charset=utf-8' -Body ([System.Text.Encoding]::UTF8.GetBytes($json))
$creada | ConvertTo-Json
Invoke-RestMethod -Method Get -Uri $uri | ConvertTo-Json
```

El POST devuelve un identificador y `nombre: Álgebra`; el listado contiene
esa asignatura. Cada ejecución del POST añade un registro independiente.
Después de `Ctrl+C` en la primera terminal, ejecutar otra vez el comando de
Uvicorn y repetir **solo el GET** en la segunda: deben mantenerse el mismo
identificador y nombre.

Para comprobar un nombre inválido (se espera HTTP 422):

```powershell
try {
    Invoke-RestMethod -Method Post -Uri $uri -ContentType 'application/json' -Body '{"nombre":"   "}'
} catch {
    [int]$_.Exception.Response.StatusCode
}
Invoke-RestMethod -Method Get -Uri $uri | ConvertTo-Json
```

El listado no cambia por la petición inválida. Documentación de la API:
[Swagger UI local](http://127.0.0.1:8000/docs) y
[OpenAPI local](http://127.0.0.1:8000/openapi.json).

Para usar Swagger UI, abrir `/docs`, desplegar `POST /asignaturas`, pulsar
**Try it out**, escribir `{"nombre":"Álgebra"}` y pulsar **Execute**: se espera
HTTP 201 con `id` y `nombre`. Después desplegar `GET /asignaturas`, pulsar
**Try it out** y **Execute** para consultar la lista (HTTP 200).
Swagger UI descarga sus recursos visuales de una CDN; la API y OpenAPI local
siguen disponibles sin esos recursos.

## Contrato de M01

| Operación | Petición | Respuesta correcta |
|---|---|---|
| `GET /asignaturas` | Sin cuerpo | 200, lista de objetos `id` y `nombre`, ordenada por `id` ascendente; `[]` si está vacía. |
| `POST /asignaturas` | JSON `{"nombre":"Álgebra"}` | 201, objeto `{"id":1,"nombre":"Álgebra"}`; el identificador lo asigna la base. |

- El nombre es obligatorio y debe ser texto, sin conversión desde números o booleanos.
- Se eliminan espacios en los extremos, también Unicode; el resultado debe contener al menos un carácter.
- Se rechaza el carácter nulo `U+0000`, incompatible con las comprobaciones de texto de SQLite.
- Se conservan acentos, mayúsculas y espacios interiores. No se impone un límite de longitud de producto.
- No se impone unicidad del nombre: dos POST válidos, incluso iguales, crean dos identificadores distintos.
- No se admiten campos adicionales, incluido `usuario_id`. El backend asigna siempre el perfil local.
- JSON mal formado, cuerpo ausente y valores inválidos devuelven 422 con `detail`, sin modificar registros. Cada error incluye `type`, `loc` y `msg`; no se devuelve el dato inválido original, que podría no ser serializable. Esto también cubre Unicode mal formado y números no finitos usados como nombre.
- Cada creación usa una transacción y solo devuelve 201 después de confirmar la escritura. Un fallo interno de persistencia devuelve 500 y revierte la transacción.

La primera migración crea únicamente `usuarios`, `asignaturas` y la tabla
técnica `alembic_version`. El perfil tiene `id=1` y nombre `Perfil local`.
La clave primaria y `CHECK (id = 1)` impiden otro perfil; las claves ajenas
se activan en cada conexión. No hay alta, edición ni borrado de perfiles.

La configuración transaccional usa el modo de Python 3.12 y activa las
claves ajenas fuera de una transacción, siguiendo la
[documentación de SQLite en SQLAlchemy](https://docs.sqlalchemy.org/en/20/dialects/sqlite.html#foreign-key-support).
Las migraciones comparten una conexión transaccional mediante la
[API de Alembic](https://alembic.sqlalchemy.org/en/latest/cookbook.html#sharing-a-connection-across-one-or-more-programmatic-migration-commands).

## Pruebas reproducibles

Desde la raíz del proyecto (si ya está en `backend`, omitir `Set-Location`):

```powershell
Set-Location .\backend
& .\.venv\Scripts\python.exe -m pytest -q -s
& .\.venv\Scripts\python.exe -m pip check
```

Las pruebas configuran rutas temporales, usan datos sintéticos y no tocan
la base viva. Comprueban migración vacía y repetida, correspondencia entre
modelo y esquema, creación/listado, perfil único, claves ajenas, rechazo de
entradas inválidas y reversión ante un fallo SQLite simulado.

La prueba `test_http_persistence_between_two_distinct_processes` ejecuta la
migración por CLI, arranca un servidor HTTP en un puerto local libre, crea
una asignatura, espera a que ese proceso termine limpiamente y arranca un
segundo proceso sobre la misma base. Comprueba igualdad de identificador y
nombre, un único perfil e integridad SQLite; imprime ambos PID como evidencia.
M03 amplía esta prueba creando temas en dos asignaturas y comprobando los
objetos completos y su separación en el segundo proceso. Las pruebas nuevas
de `test_topics.py` comprueban contrato, entradas, 404, rollback, actualización
desde M01 y restricciones de temas. Para ejecutar solo estas pruebas:

```powershell
& .\.venv\Scripts\python.exe -m pytest -q tests/integration/test_topics.py
```

## Límites de la entrega

M01 se limita al catálogo local sin autenticación; ejecutar solo en loopback.
No se han comprobado otros sistemas operativos, carga concurrente alta,
cortes de alimentación ni recuperación de una base dañada.
Las versiones quedan fijadas; no se garantiza compatibilidad con futuras actualizaciones.
R1–R14 siguen siendo resúmenes H pendientes de recuperar, con R6 eliminado.
Los pendientes D01–D12 y las tecnologías posteriores conservan su estado.
M04–M08 reutilizan el stack de M03 para el alcance de sus fichas.
El estado de módulos posteriores figura en [el contexto](context.md).
La protección de envío se limita a cada formulario montado. Los envíos desde
pestañas distintas son independientes. El formulario de alta de temas o ejercicios
pierde su texto al salir de la vista. El editor de respuesta de M06
recupera la última copia persistida de su borrador.

Estado y evidencia detallados en [la ficha M01](docs/modules/M01.md),
[la ficha M02](docs/modules/M02.md),
[la ficha M03](docs/modules/M03.md),
[la ficha M04](docs/modules/M04.md),
[la ficha M05](docs/modules/M05.md),
[la ficha M06](docs/modules/M06.md),
[la ficha M07](docs/modules/M07.md),
[la ficha M08](docs/modules/M08.md),
[contexto](context.md) y [roadmap](roadmap.md).
