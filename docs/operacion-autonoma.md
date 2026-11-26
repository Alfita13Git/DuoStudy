# Operar la tanda autónoma

`docs/tanda.md` conserva la autorización de módulos. `Autónomo: sí` activa la espera de transporte, el arbitraje reversible, las dos revisiones y el máximo de un reintento por comprobación. Con `no` siguen disponibles el revisor y los reintentos configurados. `Aceptación UI: automática` usa Chrome o Edge y Node 22 con el [guion por criterio](../frontend/e2e/README.md). `manual` pide verificar la interfaz y `delegada` conserva la modalidad anterior. El interruptor del panel aplica con **Guardar ajustes** y registra un commit local.

```powershell
pwsh -NoProfile -File scripts/auto/tanda.ps1 -Simulacro
node scripts/panel/server.mjs
pwsh -NoProfile -File scripts/auto/tanda.ps1
```

El simulacro describe el recorrido y deja la comprobación de integridad al arranque real. Una tanda activa conserva el candado y el panel puede recuperar su estado tras reiniciar el servidor local. **Parar** solicita un punto seguro y también interrumpe una espera. Si el equipo cierra el ejecutor, lanzar de nuevo aplica el punto de control guardado. Una diferencia inesperada en Git exige intervención.

## Panel local

**Ejecución** muestra el módulo actual, sus fases y lo que queda dentro del límite de la tanda. **Continuar tanda** usa el punto de control guardado. La acción principal sigue visible al cambiar a **Progreso** o a **Pendientes**, y puedes consultar ambas pestañas mientras la tanda avanza. **Progreso** enlaza al roadmap completo.

**Pendientes** reúne los bloqueos y las decisiones que requieren respuesta. Las fichas de módulo explican qué se entrega y qué criterios deben comprobarse. Cuando la cola contiene una propuesta, puedes aceptar su sugerencia o escribir una respuesta propia. Si hay una ejecución activa, el panel guarda la respuesta localmente y la registra al quedar libre el ejecutor. Las referencias históricas abiertas se pueden consultar en la misma pestaña.

**Ajustes** muestra el modelo y esfuerzo recomendados por fase según el catálogo de Codex. Con `Modelo fase N: auto` y `Esfuerzo fase N: auto` se aplica la recomendación vigente al iniciar la tanda. Si el catálogo no responde, los campos base `Modelo` y `Esfuerzo` permiten conservar el respaldo configurado. Los cambios de configuración entran en vigor en el siguiente lanzamiento.

## Paradas y resolución

- **Cuota o transporte.** El ejecutor conserva el mismo paso, con esperas de 15, 30, 45, 60, 90 y 120 minutos. Antes de continuar comprueba la autorización, la cola y el árbol. El cierre por agotamiento requiere confirmación. Corrige los fallos de modelo, cuenta o sandbox en los ajustes o en el entorno indicado.
- **Decisiones.** La cola conserva una pregunta compartida con todos los módulos afectados. El panel registra la respuesta humana y las decisiones `provisional (auto)` se muestran con sus razones y fecha. Si hay desacuerdo de clasificación, veto de riesgo o falta de mayoría, revisa la pregunta y las opciones antes de responder.
- **Navegador.** El informe indica qué criterio queda por revisar y guarda los que pasaron en `docs/evidence/Mxx/`. Usa **Aceptar y continuar** o `pwsh -File scripts/auto/tanda.ps1 -Aceptar Mxx -ContinuarTanda` después de verificar los pendientes del diff indicado.
- **Revisión.** El commit de fase 3 es candidato. El cierre y su etiqueta autónoma requieren dos OK o una resolución humana explícita. Para resolver una discrepancia o hallazgos persistentes, selecciona `Autónomo: no` y `Revisor: manual`, prepara el paquete del rango, corrige manualmente si corresponde y entrega el dictamen. Tras cerrar la resolución puedes volver a activar el modo.
- **Git y pruebas.** Retén el trabajo encontrado. Revisa `git status`, la ficha y el checkpoint. Un hook o estado fuera de alcance pide que el operador resuelva la causa. Con pruebas fallidas, corrige dentro del alcance y consulta las trazas de ambos intentos.

Una parada dura termina con código 2. **Pendientes** muestra el motivo registrado en `docs/pendientes.md` y lo que se necesita para proseguir. El panel pide confirmar que la causa está resuelta antes de reanudar. En terminal, usa `pwsh -File scripts/auto/tanda.ps1 -Modulo Mxx -ResolverParada -ContinuarTanda`.

Cada lanzamiento efectivo añade un bloque a `docs/informes/tanda-AAAA-MM-DD.md`. El panel muestra el resultado final con **Aviso: sí**. Bandeja, informes de tanda y trazas son registros locales generados. Las fichas, el registro de decisiones, las revisiones y las evidencias de módulo forman parte de los commits del flujo.

Los dictámenes automáticos pueden compartir puntos ciegos por usar el mismo modelo. Los escenarios de navegador comprueban efectos declarados en Chromium y pueden omitir casos nuevos. Git y los registros de control comprueban cambios observables en el repositorio. Los procesos de escritura dependen además del sandbox local.

## Verificación en copia temporal

- Se completaron dos módulos sintéticos con dos OK por módulo, repositorio limpio y etiquetas sobre los candidatos revisados. Las simulaciones aislaron las respuestas de Codex y el reloj.
- Se comprobó recuperación de cuota y agotamiento tras seis esperas, cuota con una propuesta irreversible ya escrita, decisión irreversible, mayoría y desacuerdo de votos, discrepancia de revisores, hallazgos persistentes, pruebas que fallan dos veces y un hook bloqueante. Las paradas evitaron el avance y el reinicio ordinario.
- En Chromium se comprobó un criterio histórico de M08 con teclado y recarga. Una aserción falsa produjo fallo, y un criterio cambiado o sin guion quedó pendiente. El panel se comprobó a 390, 850 y 1280 px y recuperó una tanda activa tras reiniciar su servidor.
