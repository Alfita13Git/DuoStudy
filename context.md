# DuoStudy — Contexto de continuidad

## Módulo en curso

Ninguno. M08 está aceptado por delegación. M09, adjuntar material local a un
ejercicio, requiere autorización expresa según el [roadmap](roadmap.md).

## Estado de módulos

| Módulo | Estado | Commit |
|---|---|---|
| M01 | Cerrado | `5c0f161` |
| M02 | Cerrado con refinamiento visual | `7cd0e28` |
| M03 | Cerrado, aceptación delegada | `1a7cd37` |
| M04 | Aceptado por delegación | Pendiente |
| M05 | Aceptado por delegación | Pendiente |
| M06 | Aceptado por delegación | Pendiente |
| M07 | Aceptado por delegación | Pendiente |
| M08 | Aceptado por delegación | Pendiente |
| M09–M45 | Pendientes de autorización | — |

Las fichas de `docs/modules/` conservan la evidencia de aceptación. El estado
anterior a la reorganización está en el [histórico de noviembre](docs/log/2026-11.md).

## Autorizaciones vigentes

- Implementación y aceptación delegada hasta M08. M09 y posteriores requieren autorización expresa.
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

Acordar cómo aislar el cierre de M04–M08 de los cambios previos de M01–M03 y
de la skill local sin seguimiento en `.agents/`. El 2026-11-21 esa mezcla
detuvo el cierre en la comprobación del árbol. Quedan pendientes la suite de
backend, el build del frontend, la etiqueta `pre-reorganizacion` y los commits
de M04–M08. M09 puede comenzar tras su autorización expresa.
