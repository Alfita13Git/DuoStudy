# Operar la tanda autónoma

`docs/tanda.md` conserva la autorización de módulos. `Autónomo: sí` activa la espera de transporte, el arbitraje reversible, las dos revisiones y el máximo de un reintento por comprobación. Con `no` siguen disponibles el revisor y los reintentos configurados. `Aceptación UI: automática` usa Chrome o Edge y Node 22 con el [guion por criterio](../frontend/e2e/README.md). `manual` pide verificar la interfaz y `delegada` conserva la modalidad anterior. El interruptor del panel aplica con **Guardar ajustes** y registra un commit local.

```powershell
pwsh -NoProfile -File scripts/auto/tanda.ps1 -Simulacro
node scripts/panel/launch.mjs --no-open
pwsh -NoProfile -File scripts/auto/tanda.ps1
```

El simulacro describe el recorrido y deja la comprobación de integridad al arranque real. Una tanda activa conserva el candado y el panel puede recuperar su estado tras reiniciar el servidor local. **Parar** solicita un punto seguro y también interrumpe una espera. Si el equipo cierra el ejecutor, lanzar de nuevo aplica el punto de control guardado. Una diferencia inesperada en Git exige intervención.

## Panel local

En Windows puedes guardar [duostudy.localhost](http://duostudy.localhost/) como marcador en Chrome. La dirección funciona en este equipo. Para abrir DuoStudy en una ventana de aplicación de Chrome, crea el acceso directo **Panel de DuoStudy** en el escritorio con `node scripts/panel/launch.mjs --install-shortcut` desde el repositorio.

[Abrir panel.cmd](../Abrir%20panel.cmd) registra la tarea de Windows para tu usuario y abre el panel en el navegador predeterminado. La tarea mantiene el panel disponible desde el inicio de sesión, aunque cierres el navegador o la terminal. El acceso directo y el lanzador reutilizan el mismo servidor. Si otro programa ocupa el puerto de la dirección corta, puedes usar [el acceso de respaldo](http://127.0.0.1:4317/). La tanda se inicia con **Continuar**. Una espera de cuota previamente autorizada puede recuperarse al volver a iniciar sesión.

**Abrir DuoStudy** abre en otra pestaña la aplicación tal como está ahora en el repositorio. La vista previa no consume cuota y usa sus propios datos de prueba, guardados en el equipo por cada versión del esquema. Si el arranque falla, consulta `scripts/auto/logs/vista-previa.log`.

- **Ejecución** muestra el módulo y la fase activos, la última actividad registrada y la cuota de Codex. **Continuar** abre el repositorio en Codex de escritorio y retoma el trabajo elegible. Si la tanda ya está activa, conserva esa ejecución. **Parar** solicita un punto seguro. Si el arranque falla, el panel muestra el paso para resolverlo y puedes consultar `scripts/auto/logs/panel-servidor.log`.
- **Progreso** muestra los módulos cerrados, los que quedan y los prerrequisitos pendientes. Enlaza al roadmap completo.
- El porcentaje del módulo se ve encima de las pestañas y avanza al completar hitos verificables. En **Ejecución** aparecen la última actividad y los pasos recientes, incluidos los resúmenes que entregan los revisores. Si ya hay una tanda activa, **Continuar** conserva esa ejecución y el foco en el panel.
- **Pendientes** explica qué entrega cada módulo, qué revisar y qué falta para proseguir. Una decisión puede mostrar hasta tres opciones con sus motivos. Puedes elegir una o escribir tu respuesta. El panel la guarda en los datos locales de DuoStudy, fuera del árbol de trabajo. El ejecutor la registra en el siguiente punto seguro. Las referencias históricas abiertas se pueden consultar en la misma pestaña.

**Ajustes** abre una ventana con el modelo y el esfuerzo recomendados para cada fase según el catálogo de Codex. Los valores `Modelo fase N: auto` y `Esfuerzo fase N: auto` usan la recomendación vigente al lanzar. Si el catálogo no responde, se conservan los valores base configurados. Los cambios de ajustes se aplican desde el siguiente lanzamiento.

El [flujo de Codex Cloud](codex-cloud.md) comparte la documentación
versionada con el panel. El diario de ejecución, la bandeja local y
las respuestas aún pendientes de aplicar pertenecen al equipo Windows.

## Cuota de Codex

Los porcentajes indican cuota restante de la cuenta utilizada por la CLI. Con un 3 % o menos en la ventana de cinco horas, la tanda guarda el módulo, la fase, las pruebas, la revisión, los cambios y el siguiente paso. Reanuda automáticamente al verificar el 100 % de esa ventana y más del 1 % semanal. **Continuar** pide una lectura nueva y reanuda desde el mismo punto si confirma más del 3 % en 5 h y más del 1 % semanal, aunque la ventana de cinco horas todavía no esté al 100 %. Con un 1 % o menos semanal, la tanda guarda el mismo punto de control y termina el ciclo automático. El límite semanal tiene prioridad. Si la cuota no se puede verificar, el ejecutor conserva el punto de control y vuelve a consultar antes de lanzar IA.

Los fallos transitorios de transporte siguen teniendo reintentos con esperas de 15, 30, 45, 60, 90 y 120 minutos. Los fallos de cuenta, modelo o sandbox se revisan con el mensaje y el registro de la fase.

## Dependencias y trabajo guardado

`docs/dependencias-tanda.json` declara las excepciones al orden conservador del roadmap. Si una entrada no figura en ese archivo, se requieren los módulos anteriores. M09 y M10 requieren M08. M10 puede seguir si una parada de M09 se puede aislar con seguridad. Los módulos que dependen del que quedó pendiente siguen esperando.

Para aislar una pausa se coteja el punto de control y se guardan solo los archivos de alcance verificado del módulo. El registro de ejecución queda visible en el panel. Al retomar, el ejecutor comprueba la rama, el historial y las rutas guardadas antes de restaurar. Los cambios ajenos, el índice preparado, un candidato en HEAD pendiente de revisión o las rutas solapadas pueden impedir que continúe la ejecución común. El panel muestra la causa y el trabajo guardado se conserva.

Si **Confirmar y continuar** apunta a un módulo estacionado y otro candidato ocupa el árbol, se retoma primero el candidato si está listo. La confirmación del módulo estacionado queda en cola para la misma tanda. Si hay que resolver una parada del candidato, **Pendientes** muestra el módulo que la tiene.

## Paradas y resolución

- **Decisiones.** Pendientes muestra una consulta por regla abierta del flujo principal de estudio. La pregunta incluye entre dos y tres opciones, sus efectos y una recomendación. Una consulta repetida reutiliza la existente. Los acuerdos se aplican desde el registro. Las soluciones técnicas dentro del alcance se registran como `técnica (auto)` y se verifican con las pruebas del módulo.
- **Navegador.** El informe indica qué criterio queda por revisar y guarda los que pasaron en `docs/evidence/Mxx/`. Usa **Aceptar y continuar** o `pwsh -File scripts/auto/tanda.ps1 -Aceptar Mxx -ContinuarTanda` después de verificar los pendientes del diff indicado.
- **Revisión.** En modo autónomo, dos revisores con hallazgos técnicos vuelven a la corrección y a las pruebas. Antes de corregir o revisar, el ejecutor verifica el índice, el alcance, el punto de control y la evidencia exigida. Un bloqueo local aparece en **Ejecución** con su siguiente paso. **Continuar** reutiliza ese bloqueo mientras el estado sea el mismo. Si el candidato puede aislarse, la tanda planifica el resto del trabajo autorizado. Si una corrección queda sin cambios comprobables o los revisores discrepan, el motivo aparece en **Ejecución → Incidencias de ejecución**. **Pendientes** se reserva para decisiones que requieren respuesta.
- **Git y pruebas.** Retén el trabajo encontrado. Revisa `git status`, la ficha y el checkpoint. Un hook o estado fuera de alcance pide que el operador resuelva la causa. Con pruebas fallidas, corrige dentro del alcance y consulta las trazas de ambos intentos.

Una parada dura que impide seguir con la tanda termina con código 2. **Pendientes** muestra el motivo registrado en `docs/pendientes.md` y lo que se necesita para proseguir. El panel pide confirmar que la causa está resuelta antes de reanudar. En terminal, usa `pwsh -File scripts/auto/tanda.ps1 -Modulo Mxx -ResolverParada -ContinuarTanda`.

Cada lanzamiento efectivo añade un bloque a `docs/informes/tanda-AAAA-MM-DD.md`. El panel muestra el resultado final con **Aviso: sí**. Bandeja, informes de tanda y trazas son registros locales generados. Las fichas, el registro de decisiones, las revisiones y las evidencias de módulo forman parte de los commits del flujo.

Los dictámenes automáticos pueden compartir puntos ciegos por usar el mismo modelo. Los escenarios de navegador comprueban efectos declarados en Chromium y pueden omitir casos nuevos. Git y los registros de control comprueban cambios observables en el repositorio. Los procesos de escritura dependen además del sandbox local.


La corrección recibe los hallazgos del candidato, sus rutas y pruebas, los criterios de la ficha y referencias concretas. Tras probar la corrección, una revisión de solo lectura examina el intervalo entre el candidato anterior y el nuevo. Cada causa dispone de dos intentos automáticos en total. El contador se guarda en el punto de control justo antes de iniciar la corrección y sigue vigente al reanudar. Si falta evidencia, se registra la comprobación pendiente y se detiene la revisión. Para resolver estas paradas, incorpora al árbol de trabajo la corrección o la prueba dentro del alcance y después confirma. Se verifica el nuevo candidato con pruebas y dos revisiones independientes. Para examinar el candidato completo corregido se exige que las pruebas del candidato hayan pasado y que la revisión incremental del intervalo exacto acredite cada causa abierta. Para cerrar, son obligatorios dos OK independientes sobre el mismo candidato completo, desde la base original del módulo. Las lentes son Datos y contratos y Seguridad y regresiones. Los resultados se guardan por intervalo, candidato y lente. Una reanudación reutiliza los resultados ya guardados para ese mismo intervalo, incluido el primer OK si se detuvo antes del segundo.

El registro local `scripts/auto/logs/Mxx-f5-consumo.jsonl` guarda cada llamada con candidato, modelo, esfuerzo, resultado y el contador que publica el CLI si está disponible. Si una revisión devuelve un formato que no se puede normalizar de forma inequívoca, se conserva su respuesta para el diagnóstico.

La simulación del cierre se ejecuta con **pwsh -NoProfile -File scripts/auto/tests/pruebas-cierre.ps1**. Los escenarios `-Escenario sin-evidencia` y `-Escenario limite` comprueban las dos paradas en repositorios temporales.

### Aceptación manual tras una corrección de interfaz

Incidencia del panel. Con autonomía desactivada, revisión manual y
aceptación manual, «Confirmar y continuar» en una parada de fase 5 por
hallazgos persistentes exige que exista un dictamen del nuevo rango.
La validación del panel se ejecuta antes de que la tanda pueda registrar
la aceptación pendiente del nuevo commit de frontend.

Para este caso, desde la raíz usa
`pwsh -NoProfile -File scripts/auto/tanda.ps1 -Modulo Mxx -HastaFase 5 -ResolverParada`.
La consola registra primero la aceptación pendiente. Una vez comprobado
el candidato en el navegador, `-Aceptar Mxx` retoma su revisión manual.
El dictamen sigue siendo obligatorio para el cierre. La incidencia queda
fuera del cierre autónomo de M09, cuya aceptación es automática.

## Verificación

La [interfaz oficial de Codex App Server](https://learn.chatgpt.com/docs/app-server#6-rate-limits-chatgpt) devolvió ambas ventanas con la instalación y la cuenta del ejecutor. Esta consulta se hizo sin generar una sesión de trabajo.

`pwsh -NoProfile -File scripts/auto/tests/pruebas-cuota.ps1` verifica las transiciones de cuota. En copias temporales se comprobó además la recuperación de una espera con cambios parciales, la reanudación entre dos revisiones sin repetir la primera y la aplicación de una respuesta enviada desde el panel mientras un módulo independiente estaba en curso. El módulo que esperaba la decisión se restauró y cerró después. Dos aperturas del lanzador reutilizaron el mismo servidor.

### Pruebas del flujo anterior

- Se completaron dos módulos sintéticos con dos OK por módulo, repositorio limpio y etiquetas sobre los candidatos revisados. Las simulaciones aislaron las respuestas de Codex y el reloj.
- Se comprobó recuperación de cuota y agotamiento tras seis esperas, cuota con una propuesta irreversible ya escrita, decisión irreversible, mayoría y desacuerdo de votos, discrepancia de revisores, hallazgos persistentes, pruebas que fallan dos veces y un hook bloqueante. Las paradas evitaron el avance y el reinicio ordinario.
- En Chromium se comprobó un criterio histórico de M08 con teclado y recarga. Una aserción falsa produjo fallo, y un criterio cambiado o sin guion quedó pendiente. El panel se comprobó a 390, 850 y 1280 px y recuperó una tanda activa tras reiniciar su servidor.
