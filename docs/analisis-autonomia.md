# Análisis de autonomía de DuoStudy

Base de lectura: checkout de Escritorio, `344e5cc`, más los cambios locales preexistentes de M09. Las referencias de línea corresponden a esa base. Se contrastaron el ejecutor, las plantillas de fase, el panel, el roadmap y las fichas de ejecución.

## 1. Inventario de paradas

| Punto | Motivo y estado actual | Quién lo resuelve y acción del panel |
|---|---|---|
| F01 · Cuota y transporte | Un Codex interrumpido conserva el parcial admitido y sale como `parado`. El motivo distingue cuota, autenticación, sandbox y modelo (`scripts/auto/tanda.ps1:249–291,766–775`). | Operador espera, reautentica o corrige el entorno y pulsa Lanzar / Reanudar (`scripts/panel/actions.js:31–61`). |
| F02 · Decisiones | La cola bloquea el módulo o rango antes de cada fase; una sesión de escritura redacta los provisionales (`scripts/auto/tanda.ps1:117–135,581–617`, `docs/fases/fase1.md:3–7`). | Operador elige la recomendación o registra su texto literal. Después relanza (`scripts/panel/state.mjs:166–193`). |
| F03 · UI | Manual pausa antes del commit en fase 3 y vincula el diff frontend; delegada queda a cargo de la misma sesión que entrega (`scripts/auto/tanda.ps1:91–107,585–600,640–665`). | Aceptar o Hay fallo; la modificación del diff impide reutilizar la aceptación (`scripts/panel/actions.html:43–59`). |
| F04 · Revisión | La ficha o las rutas activan fase 4. Una sesión devuelve OK o hallazgos. Fase 5 corrige una vez; si persisten, pausa (`scripts/auto/tanda.ps1:457–524,668–714`). | En manual, copiar prompt, abrir proveedor, pegar resultado y reanudar. Los rangos se comprueban en `scripts/panel/review.mjs:31–61,149–180`. |
| F05 · Parada, observación y arranque | Un `-HastaFase` deja la siguiente fase como `parado`. Parar funciona entre operaciones; el estado activo y el resultado del hijo se pierden al reiniciar Node (`scripts/auto/tanda.ps1:34–37,744–775`, `scripts/panel/server.mjs:102–135,158–165`). | Operador consulta registros o la ficha y relanza tras resolver. Un candado separa las ejecuciones. |
| F06 · Cierre | Se registra `hecho` con contexto y pruebas; el informe de cinco líneas queda en stdout. La compilación del roadmap avisa si falla (`scripts/auto/tanda.ps1:216–241,716–737`). | El operador recopila resultados, revisiones y motivos desde varias vistas. |
| F07 · Árbol, alcance y Git | Se comparan HEAD, índice y rutas; conflictos, fichas/scope ausentes y commits o etiquetas inesperados paran. M09 está parado en fase 1 por `context.md`, sin pruebas ni commit (`scripts/auto/tanda.ps1:110–115,153–193,264–291,359–399,542–553`, `docs/runs/M09.json:2–9`). | Preservar el trabajo, revisar el diff y el checkpoint. El panel muestra guía por motivo, no restaura el árbol (`scripts/panel/actions.js:31–61`). |
| F08 · Pruebas y formatos | La fase 2 pide correcciones y vuelve a probar. Las fases de aceptación y cierre relanzan comandos fallidos, y rechazan formatos incompletos (`scripts/auto/tanda.ps1:306–351,620–659,720–731`). | Tras agotar reintentos o invalidar el contrato, inspeccionar trazas y decidir cómo resolver. |

M01–M08 representan cierres históricos con evidencia y estados heterogéneos. M09 conserva un checkpoint local anterior a la preparación aunque la ficha y el contexto digan «preparado». La cola está vacía en la base leída. El registro menciona R12b en M09/M16 y la ficha M09 acota su aplicación a correcciones futuras (`docs/cola-decisiones.md:3–8`, `docs/decisions.md:21,36`, `docs/modules/M09.md:5–13`).

Se recorrieron Resumen, Fases, Tiempo y Ficha en un clon temporal con Chromium a 390, 850 y 1280 px. Se abrieron ajustes, decisiones y revisión. La página completa conservó su ancho en las tres vistas.

## 2. Preguntas con evidencia

- **Cuota a mitad de fase.** Se guardan cambios permitidos sin incrementar el intento funcional hasta que Codex termina (`tanda.ps1:287–291,633–637`). Reintentar el mismo paso tras volver a verificar autorización, alcance e integridad. Los fallos definitivos de modelo, credenciales y sandbox requieren resolución.
- **Servidor cerrado.** Node guarda el trabajo en memoria y lee pipes ligados al servidor (`server.mjs:102–135`). La tanda debe sobrevivir con salida en disco, y el panel que se reinicia debe recuperar señal, estado y resultado. Si muere el ejecutor, aplicar las reglas del punto de control.
- **Árbol sucio o escritura fuera de alcance.** Git detecta diferencias de rutas/índice/HEAD y detiene (`tanda.ps1:46–65,110–115,153–193,270–285`). Conservar el parcial y pedir revisión. Nunca aceptar un nuevo baseline después de detectar deriva. La comparación de Git no vigila archivos arbitrarios fuera del repositorio.
- **Revisión mal formateada.** El legado acepta `OK` seguido de prosa adversa sin numerar (`tanda.ps1:401–406`, `scripts/panel/review.mjs:131–146`). En el modo autónomo se exige un contrato estructurado y se bloquea cualquier dato incompleto o incompatible.
- **Hook fallido.** `git add` ocurre antes del commit y puede dejar rutas staged. El ejecutor valida parentesco, asunto y rutas solo después del éxito (`tanda.ps1:359–377`). Inspeccionar HEAD e índice, conservar el hook y parar sin repetir automáticamente.
- **Una decisión compartida.** El campo Bloquea expresa un rango, varios módulos o todos y se lee antes de cada fase (`tanda.ps1:117–135`). Una misma respuesta resuelve la entrada de cola tras constar en el registro (`state.mjs:166–193`). Las decisiones transversales quedan reservadas aunque tres agentes coincidan.
- **Prueba intermitente.** Un éxito en el segundo intento puede ocultar un fallo (`tanda.ps1:346–351,621–637`). Conservar ambas trazas, informar la recuperación y parar si vuelve a fallar tras el reintento. Cuota y reintento de prueba llevan contadores separados.
- **Corte entre escrituras.** Journal, run y HEAD pueden discrepar si el proceso cae justo al consolidar un commit (`tanda.ps1:138–150,665–682,734–759`). Ante un estado ambiguo frenar; una etiqueta inicial tampoco acredita el cierre. La bandeja e informe deben sobrevivir al cierre del panel.

## 3. Pasada adversarial

- Un escritor podría declarar cumplidos criterios que nunca ejecutó o añadir al alcance la propia infraestructura (`tanda.ps1:542–553,640–659`). Congelar superficies de gobierno, vincular evidencia UI a la ficha y al diff, y revisar el candidato desde sesiones nuevas. El módulo de aceptación no puede dar valor probatorio a una captura aislada.
- El mismo revisor puede repetir el sesgo de implementación, una sesión posterior puede leer el voto anterior y la corrección puede reescribir su propio informe (`tanda.ps1:500–524,688–699`). Aislar outputs, usar dos lentes y conservar el reporte de revisión fuera del alcance del corrector.
- Si un detector confunde cuota con un error de modelo o se confía en una propuesta escrita como si fuera un voto, el proceso puede entrar en bucle o aceptar una decisión transversal. Poner topes, errores tipados y vetos antes de avanzar.
- Ficha, UI y checkout pueden cambiar tras una aprobación. Revalidar antes del commit y repetir navegador si la corrección toca frontend. La prueba de teclado o persistencia necesita aserciones de su efecto observado.

## 4. Reconciliación

| Clasificación | Resultado |
|---|---|
| Automatizar | F06, resumen determinista con fase, estado, decisiones, evidencia y pendientes. Actualizar el panel al salir. |
| Automatizar con salvaguarda | F01, retry tipado con snapshot y techo. F02, tres análisis independientes, compatibilidad de alcance y veto. F03, prueba registrada más evidencia y excepción por criterio. F04, dos revisiones estrictas y a lo sumo una corrección. F05, aviso y reapertura sin lanzar un segundo proceso. F08, un reintento de pruebas. |
| Mantener humano | Decisiones irreversibles o transversales, push y borrados, cambios fuera de alcance, hallazgos persistentes, fallo posterior al reintento, desacuerdos de juicio y aceptación que no se pueda comprobar. Árbol ajeno, hooks fallidos, configuración inválida e incoherencia del punto de control requieren resolver su causa. |

Dos votos coincidentes pueden decidir una preferencia reversible cuando el tercero difiere solo en la opción y confirma alcance y riesgo aceptables. Un veredicto de revisión OK frente a hallazgos detiene la tanda. Dos revisores que detectan hallazgos coinciden en que hace falta corregir y se conserva la unión de sus informes.
