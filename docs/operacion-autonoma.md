# Operar la tanda autónoma

`docs/tanda.md` conserva la autorización de módulos. `Autónomo: sí` activa la espera de transporte, el arbitraje reversible, las dos revisiones y el máximo de un reintento por comprobación. Con `no` siguen disponibles el revisor y los reintentos configurados. `Aceptación UI: automática` usa Chrome o Edge y Node 22 con el [guion por criterio](../frontend/e2e/README.md). `manual` pide verificar la interfaz y `delegada` conserva la modalidad anterior. El interruptor del panel aplica con **Guardar ajustes** y registra un commit local.

```powershell
pwsh -NoProfile -File scripts/auto/tanda.ps1 -Simulacro
node scripts/panel/server.mjs
pwsh -NoProfile -File scripts/auto/tanda.ps1
```

El simulacro describe el recorrido y deja la comprobación de integridad al arranque real. Una tanda activa conserva el candado y el panel puede recuperar su estado tras reiniciar el servidor local. **Parar** solicita un punto seguro y también interrumpe una espera. Si el equipo cierra el ejecutor, lanzar de nuevo aplica el punto de control guardado. Una diferencia inesperada en Git exige intervención.

## Paradas y resolución

- **Cuota o transporte.** El ejecutor conserva el mismo paso, con esperas de 15, 30, 45, 60, 90 y 120 minutos. Antes de continuar comprueba la autorización, la cola y el árbol. El cierre por agotamiento requiere confirmación. Corrige los fallos de modelo, cuenta o sandbox en los ajustes o en el entorno indicado.
- **Decisiones.** La cola conserva una pregunta compartida con todos los módulos afectados. El panel registra la respuesta humana y las decisiones `provisional (auto)` se muestran con sus razones y fecha. Si hay desacuerdo de clasificación, veto de riesgo o falta de mayoría, revisa la pregunta y las opciones antes de responder.
- **Navegador.** El informe indica qué criterio queda por revisar y guarda los que pasaron en `docs/evidence/Mxx/`. Usa **Aceptar** o `pwsh -File scripts/auto/tanda.ps1 -Aceptar Mxx` después de verificar los pendientes del diff indicado.
- **Revisión.** El commit de fase 3 es candidato. El cierre y su etiqueta autónoma requieren dos OK o una resolución humana explícita. Para resolver una discrepancia o hallazgos persistentes, selecciona `Autónomo: no` y `Revisor: manual`, prepara el paquete del rango, corrige manualmente si corresponde y entrega el dictamen. Tras cerrar la resolución puedes volver a activar el modo.
- **Git y pruebas.** Retén el trabajo encontrado. Revisa `git status`, la ficha y el checkpoint. Un hook o estado fuera de alcance pide que el operador resuelva la causa. Con pruebas fallidas, corrige dentro del alcance y consulta las trazas de ambos intentos.

Una parada dura termina con código 2. La bandeja **Pendientes de ti** se lee de `docs/pendientes.md`. Resuelve su acción y usa **Confirmar resolución y reanudar** o `pwsh -File scripts/auto/tanda.ps1 -Modulo Mxx -ResolverParada`. Abrir el panel o usar el arranque normal conserva la parada. La aceptación humana usa su botón específico.

Cada lanzamiento efectivo añade un bloque a `docs/informes/tanda-AAAA-MM-DD.md`. El panel muestra el resultado final con **Aviso: sí**. Bandeja, informes de tanda y trazas son registros locales generados. Las fichas, el registro de decisiones, las revisiones y las evidencias de módulo forman parte de los commits del flujo.

Los dictámenes automáticos pueden compartir puntos ciegos por usar el mismo modelo. Los escenarios de navegador comprueban efectos declarados en Chromium y pueden omitir casos nuevos. Git y los registros de control comprueban cambios observables en el repositorio. Los procesos de escritura dependen además del sandbox local.


## Verificación en copia temporal

- Se completaron dos módulos sintéticos con dos OK por módulo, repositorio limpio y etiquetas sobre los candidatos revisados. Las simulaciones aislaron las respuestas de Codex y el reloj.
- Se comprobó recuperación de cuota y agotamiento tras seis esperas, cuota con una propuesta irreversible ya escrita, decisión irreversible, mayoría y desacuerdo de votos, discrepancia de revisores, hallazgos persistentes, pruebas que fallan dos veces y un hook bloqueante. Las paradas evitaron el avance y el reinicio ordinario.
- En Chromium se comprobó un criterio histórico de M08 con teclado y recarga. Una aserción falsa produjo fallo, y un criterio cambiado o sin guion quedó pendiente. El panel se comprobó a 390, 850 y 1280 px y recuperó una tanda activa tras reiniciar su servidor.
