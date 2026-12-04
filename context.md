# DuoStudy — Contexto de continuidad

## Módulo en curso

M09, **Adjuntar material local**, está detenido en fase 5. El candidato
«M09: conservar el ejercicio al renovar la sesión de adjuntos» preserva
la ruta del ejercicio y recupera su material sin recargar la vista.
Consulta [la ficha](docs/modules/M09.md), [el estado](docs/runs/M09.json) y
[las revisiones](docs/reviews/M09.md).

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
| M09 | Implementado, cierre y revisión pendientes | candidato de renovación de sesión |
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

Revisar el intervalo desde M09 (bf9015f) hasta el candidato de renovación
de sesión. En Windows pasaron la compilación, las regresiones de arranque
y los tres criterios de Chromium. El [informe renovado](docs/evidence/M09/736817519300-f5-intento1/resultado.json)
y la [prueba del fragmento](docs/evidence/M09/renovacion-sesion-2026-12-04/resultado.json)
se guardan con el candidato. Los dictámenes de bf9015f se conservan como
historial.

Tras el OK incremental, obtener dos OK independientes desde la base
original (f54c670) hasta ese mismo candidato y ejecutar las comprobaciones
finales. La [incidencia del panel manual](docs/operacion-autonoma.md#aceptación-manual-tras-una-corrección-de-interfaz)
se documenta aparte. M10 queda pendiente.
