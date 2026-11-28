# DuoStudy — Contexto de continuidad

## Módulo en curso

M09 está preparado para fase 2; su alcance, criterios y pruebas previstas constan en la [ficha](docs/modules/M09.md). M08 permanece aceptado por delegación.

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
| M09 | Preparado para implementación | — |
| M10–M45 | Consultar límite de tanda | — |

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
- Commit local por módulo aceptado con mensaje «Mxx: …». Sin push ni publicación.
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

Implementar M09 en fase 2 y verificar sus criterios con datos temporales. La preparación no ejecutó pruebas. R12b permanece pendiente para correcciones.

