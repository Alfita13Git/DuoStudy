# Recursos de terceros

## Open Design — sistema inspirado en Duolingo

Copyright 2026 Open Design contributors. Licencia Apache-2.0:
[texto íntegro](open-design-LICENSE.txt).

Origen: https://github.com/nexu-io/open-design/tree/main/design-systems/duolingo
Archivos consultados: tokens.css, components.html y DESIGN-es.md. El bloque
original de tokens.css se conserva al principio de frontend/src/styles.css.
Modificaciones de DuoStudy (2026-11-15): estilos de aplicación propios añadidos
después del bloque original, adaptación Nunito y variables adicionales de acento.
No se incorporan mascotas, logotipos ni fuentes propietarias de Duolingo.
Guía secundaria de estilo: https://www.shadcn.io/design/duolingo (sin copiar código).

## Nunito

Copyright 2014 The Nunito Project Authors (https://github.com/googlefonts/nunito).
Licencia SIL Open Font License 1.1: [texto íntegro](Nunito-OFL.txt).

Fuente variable normal, sin modificar: frontend/public/fonts/Nunito-Variable.ttf.
Origen: https://github.com/google/fonts/blob/main/ofl/nunito/Nunito%5Bwght%5D.ttf
Servida localmente mediante @font-face, pesos 200–1000, font-display: swap.
La licencia también se incluye en frontend/public/fonts/OFL.txt para que Vite
la copie a dist/fonts junto a la fuente al compilar.
Nunito es una adaptación de DuoStudy, no la tipografía original de las referencias.
