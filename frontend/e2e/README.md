# Aceptación de interfaz de DuoStudy

El ejecutor usa Node 22 y el protocolo de depuración de Chromium. Puede usar
Chrome o Edge instalado. Si el ejecutable está en otra ubicación, indica su
ruta absoluta en `DUOSTUDY_CHROMIUM` para la ejecución. Prepara el entorno
habitual de backend y ejecuta `npm ci` en `frontend/`.

La prueba arranca Vite y la API en puertos de loopback, con compilación, base,
materiales y perfil de navegador temporales. Usa exclusivamente datos sintéticos
en los guiones. Para preparar o comprobar el guion de un módulo:

```powershell
node scripts/auto/aceptacion-ui.mjs --criterios M08
$e2e = New-Item -ItemType Directory -Path ("docs/evidence/M08/prueba-" + [guid]::NewGuid())
node scripts/auto/aceptacion-ui.mjs M08 $e2e.FullName
```

La ficha debe tener una sección `## Criterios de aceptación` con una lista
numerada consecutiva desde 1. Copia a `frontend/e2e/Mxx.json` el identificador
y el `sha256` de cada criterio que cubre el guion. La huella identifica el
criterio completo, con espacios normalizados y texto Unicode NFC. Si cambia
un criterio, revisa su escenario antes de actualizar la huella.

El archivo contiene `version: 1` y un objeto `criterios`. Cada entrada tiene
`sha256` y `pasos`. Usa `frontend/e2e/M08.json` como ejemplo de caso. Los
pasos se ejecutan en orden sobre una base temporal compartida, así que cada
escenario debe preparar y seleccionar sin ambigüedad sus propios datos.

| Acción | Campos adicionales |
|---|---|
| `navegar` | `ruta` relativa al servidor temporal, comenzando con `/` y con fragmento si aplica |
| `recargar`, `reiniciarApi` | Ninguno |
| `ancho` | `px` entre 320 y 1920 |
| `pulsar` | `selector` CSS |
| `rellenar` | `selector`, `texto` |
| `tecla` | `selector`, `tecla` (Tab busca el control, Enter y Space exigen foco) |
| `subir` | `selector`, `nombre` de archivo simple, `contenido` sintético |
| `texto`, `valor` | `selector`, `esperado` |
| `visible`, `ausente` | `selector` |
| `peticion` | `ruta` bajo `/api/`, `metodo`, `estado` HTTP, `cuerpo` JSON opcional |
| `json` | `ruta` bajo `/api/`, `esperado` (GET 200 y cuerpo exacto) |

Comprueba los efectos observables de cada criterio. Incluye al menos una
acción de navegador y una aserción de navegador posterior a la última acción.
Cada criterio que pasa deja un PNG y un
registro con su huella y sus pasos. Los criterios sin guion válido se devuelven
por separado para aceptación humana. El caso histórico de M08 ilustra la
comprobación de su primer criterio.
