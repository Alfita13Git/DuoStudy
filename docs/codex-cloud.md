# Trabajar en DuoStudy desde Codex Cloud

## Preparación

En [Codex Cloud](https://chatgpt.com/settings/codex-cloud), crea o edita el
entorno privado **DuoStudy** con el repositorio
[alfita133/DuoStudy](https://github.com/alfita133/DuoStudy).
Desde la raíz del checkout, configura Python 3.12 y Node 22 según
las versiones fijadas en el repositorio. Usa los dominios de gestores de
paquetes para instalar. Las comprobaciones de base usan datos sintéticos
y pueden ejecutarse con las dependencias ya instaladas.

```bash
bash scripts/cloud.sh setup
bash scripts/cloud.sh check
```

El segundo comando ejecuta pytest con SQLite temporal, compila el
frontend y regenera el roadmap estático. Para cambios en el ejecutor,
usa PowerShell 7 y comprueba las simulaciones documentadas en
[Operar la tanda autónoma](operacion-autonoma.md). Para cambios de
interfaz, consulta la [guía de aceptación](../frontend/e2e/README.md)
y usa Chromium con datos sintéticos. El resultado de la comprobación
básica deja pendiente cualquier aceptación de interfaz que no se haya
ejecutado sobre el candidato.

## Empezar o revisar una tarea

En la app ChatGPT del iPhone, abre **Codex** y elige **Nube**. Busca
**DuoStudy** en el selector de entornos y envía «Continúa con la
siguiente tarea de DuoStudy».
Elige **Sol** si aparece el selector de modelo. Abre esa misma tarea
para consultar el resultado, archivos, diff y pruebas. Si aparece
**Crear pull request**, úsalo para revisar la rama frente a main.
Ejecuta las comprobaciones en la tarea y deja el resultado en la PR.
Después de revisar y fusionar la PR, una nueva tarea podrá retomar
el estado publicado. Con el entorno predeterminado, incluye
`alfita133/DuoStudy` en el primer mensaje y pide que lo prepare.

Una tarea nueva puede empezar desde una instantánea del entorno. Antes de
leer el punto de control, comprueba los commits recientes mediante
`git fetch origin main` y, con el árbol limpio, avanza con `git merge --ff-only FETCH_HEAD`.
Si la rama tiene trabajo propio, revisa su base y conserva ese trabajo.

El 3 de diciembre de 2026 una tarea nueva abrió la instantánea
(e8618b6), leyó el estado, ejecutó 159 pruebas, compiló el frontend,
verificó el roadmap, encontró Chromium en /usr/bin/chromium y revirtió
una edición temporal. Luego trajo los commits nuevos desde GitHub y
avanzó a main (6588494) con el árbol limpio. Cloud usó Python 3.12.14 y
Node 22.17.1. La aceptación en Chromium del candidato de M09 queda pendiente.

Prueba reversible para un entorno nuevo:

> Usa main de alfita133/DuoStudy. Confirma la rama y el commit,
> lee AGENTS.md y context.md, e indica cuál es la siguiente tarea.
> Ejecuta bash scripts/cloud.sh setup si faltan dependencias y después
> bash scripts/cloud.sh check. Añade al final de este archivo una línea
> temporal «Prueba de Codex Cloud», muestra el diff y retírala.
> Devuelve el resultado y git status --short. Mantén M09 en su fase actual.

Consulta [Codex en el móvil](https://learn.chatgpt.com/docs/mobile) y
[Entornos de Cloud](https://learn.chatgpt.com/docs/environments/cloud-environments).

## Seguimiento y panel de Windows

El panel interactivo usa un servidor local, la sesión de Codex de
escritorio y el ejecutor de Windows. Su vista estática puede
regenerarse en Linux con `node scripts/roadmap/build.mjs` a partir de
estos archivos:

| Información | Archivo que se actualiza al entregar |
|---|---|
| Próxima tarea y punto de control legible | [context.md](../context.md) |
| Fases, módulos y requisitos futuros | [roadmap.md](../roadmap.md), [docs/fases/](fases/) y [especificación](../architecture_and_requirements.md) |
| Estado y fase de ejecución, candidato, pruebas y revisión | [docs/runs/](runs/), fichas en [docs/modules/](modules/) y [docs/reviews/](reviews/) |
| Ajustes y límite autorizado de tanda | [docs/tanda.md](tanda.md) y [dependencias](dependencias-tanda.json) |
| Decisiones y requisitos pendientes | [registro](decisions.md) y [cola](cola-decisiones.md) |

El porcentaje se calcula a partir de los hitos alcanzados. Al cerrar
un módulo, actualiza su ficha, el estado, el contexto y el roadmap.
Registra en la PR el candidato, las comprobaciones ejecutadas y los
pendientes. El panel de Windows leerá el avance después de incorporar
la PR a su copia de trabajo y regenerar el roadmap.

La bandeja generada, la cuota, los logs, el diario de reanudación y las
respuestas aún sin aplicar son locales. Resume en `context.md` el motivo
de parada y la acción siguiente cuando sean necesarios para continuar.

Antes de retomar el ejecutor de Windows desde una copia actualizada, revisa
el candidato y el diario local. El diario queda asociado a sus commits y
puede exigir reconciliar el punto de control si avanzó main.
