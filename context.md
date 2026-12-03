# DuoStudy — Contexto de continuidad

## Módulo en curso

M09, **Adjuntar material local**, está implementado y detenido en fase 5
(cierre). El último candidato de producto es M09 (dcfad68). El punto de
control de Windows conserva la parada por una ruta inválida (incidencia
33a603c3af8c). En Cloud, la revisión incremental del candidato obtuvo OK
y Chromium aprobó sus tres criterios de aceptación el 3 de diciembre.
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

Retomar el cierre de M09 con **dos revisiones completas e independientes
de M09 (f54c670..dcfad68)**, Datos y contratos y Seguridad y regresiones.
Los dos intentos con el CLI en Cloud devolvieron 403 antes del dictamen.
La revisión automática del entorno denegó el acceso a `chatgpt.com`.
En Windows, usar la copia que conserva `scripts/auto/logs/M09-estado.json`
y la incidencia 33a603c3af8c. Desde su raíz, ejecutar
`pwsh -NoProfile -File scripts/auto/tanda.ps1 -Modulo M09 -HastaFase 5 -ResolverParada`.
El ejecutor debe vincular la evidencia a su diario, guardar ambos dictámenes
y completar las pruebas finales. [Diagnóstico y reanudación](docs/reviews/M09.md#intento-de-cierre-de-fase-5-en-cloud--2026-12-03)

En Cloud se volvió a verificar la [evidencia de Chromium](docs/evidence/M09/cloud-dcfad68/resultado.json)
del candidato y su correspondencia con los tres criterios. Sigue vigente
el OK incremental (7fc745a..dcfad68). El siguiente trabajo se limita a M09.

Comprobaciones del 3 de diciembre en Cloud. Pasaron 159 pruebas de backend,
la compilación del frontend, la regeneración del roadmap, las regresiones
de M09 y la simulación de cierre. La [ficha de M09](docs/modules/M09.md)
enlaza el dictamen y las capturas del candidato. El cierre sigue pendiente.

