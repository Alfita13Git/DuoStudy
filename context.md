# DuoStudy — Contexto de continuidad

## Módulo en curso

M09, **Adjuntar material local**, está implementado y detenido en fase 5
(cierre). El último candidato de producto es M09 (dcfad68). El punto de
control del 2 de diciembre registra que la revisión incremental se detuvo
por un hallazgo con una ruta inválida (incidencia 33a603c3af8c).
Consulta [la ficha](docs/modules/M09.md), [el estado](docs/runs/M09.json) y
[las revisiones](docs/reviews/M09.md). Hay cambios del ejecutor y del panel
posteriores al candidato, conservados en el historial.

M10, **Examen dividido**, quedó estacionado en fase 1, sin archivos de
implementación guardados. Se acordó compartir el estado de cada ejercicio
entre el tema y los exámenes que lo referencian. Consulta
[D-M10-identidad-ejercicio](docs/decisions.md) y [su estado](docs/runs/M10.json).

## Estado de módulos

| Módulo | Estado | Commit |
|---|---|---|
| M01 | Cerrado | `M01` |
| M02 | Cerrado con refinamiento visual | `M02` |
| M03 | Cerrado, aceptación delegada | `M03` |
| M04 | Cerrado, aceptación delegada | `M04-M08` |
| M05 | Cerrado, aceptación delegada | `M04-M08` |
| M06 | Cerrado, aceptación delegada | `M04-M08` |
| M07 | Cerrado, aceptación delegada | `M04-M08` |
| M08 | Cerrado, aceptación delegada | `M04-M08` |
| M09 | Implementado, cierre y revisión pendientes | candidato M09 (dcfad68) |
| M10 | Preparación detenida en fase 1 | — |
| M11–M45 | Fuera del límite actual de tanda | — |

Las fichas de `docs/modules/` conservan la evidencia de aceptación. El estado
anterior a la reorganización está en el [histórico de noviembre](docs/log/2026-11.md).

Cierre del 2026-11-21. Pasaron 113 pruebas de backend (`python -m pytest -q -s`
con el intérprete de `backend/.venv`) y `npm run build` en `frontend/`.
La etiqueta local `pre-reorganizacion` apunta a `1a7cd37`. El commit conjunto
conserva la implementación aceptada, incluidos los cambios compartidos entre módulos.

Segunda revisión de `74402e6..0b0bdc5`: OK en persistencia, contratos de API y
reglas de negocio. La revisión fue estática. La evidencia de navegador y cierre
forzado se conserva en las fichas de aceptación.

## Autorizaciones vigentes

- La implementación y aceptación delegada se rigen por el límite de [docs/tanda.md](docs/tanda.md).
- Commit por módulo aceptado con mensaje «Mxx: …». En Cloud se entrega por pull request privada según [AGENTS.md](AGENTS.md#continuar-en-codex-cloud).
- Las decisiones reversibles se registran como provisionales y el trabajo continúa. Las decisiones irreversibles o que afectan a varios módulos se consultan.
- Las reglas de revisión, cuota y cierre de tanda están en [AGENTS.md](AGENTS.md#autorizaciones-permanentes).

## Decisiones abiertas

- D01. Recuperar la redacción congelada de R1–R14. Los resúmenes históricos y
  los acuerdos literales para M06–M08 constan en el [registro de decisiones](docs/decisions.md).
- R12b. Vincular las referencias adjuntas utilizadas en una corrección.
- D11. Conciliar el guardado manual con la persistencia de eventos automáticos
  al preparar los módulos que los generen.
- Los demás pendientes están en la [especificación](architecture_and_requirements.md#14-pendientes-antes-de-los-módulos-afectados).

## Próxima acción

Retomar el cierre de M09 por la **revisión incremental de M09
(7fc745a..dcfad68)**. Lee los hallazgos del intervalo anterior en
[docs/reviews/M09.md](docs/reviews/M09.md). Verifica las causas con
comprobaciones reproducibles y deja el resultado en ese archivo, con
rutas relativas y líneas en un campo separado cuando uses el esquema
estructurado. Para ver las rutas cambiadas del candidato completo, ejecuta
`git diff --name-only f54c670..dcfad68`. El paquete de cambios del ejecutor conserva las pruebas
de cierre y el control por causa. Registra cualquier evidencia que falte.

El cierre completo exige aceptación de navegador vinculada al candidato
que se vaya a cerrar y dos revisiones completas OK sobre ese mismo
candidato, desde la base original (f54c670). Contrasta la evidencia
existente con el código que pruebas. M10 puede seguir si se aísla
una parada de M09 según [las dependencias](docs/dependencias-tanda.json).
En ese caso el primer paso de M10 es redactar su ficha con los criterios
de aceptación y la identidad de ejercicio ya acordada.

Comprobaciones del 3 de diciembre en Windows: 159 pruebas de backend,
build de frontend, simulaciones de cierre y cuota, y regresiones de
arranque de M09. La [prueba de Cloud](docs/codex-cloud.md#empezar-o-revisar-una-tarea)
comprobó el mismo flujo de backend, compilación y roadmap desde el
repositorio privado. El cierre de M09 sigue pendiente.

