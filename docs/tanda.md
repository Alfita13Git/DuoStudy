Autónomo: sí
Límite: M10
Revisor: codex
Reintentos: 1
Modelo: gpt-6.2-sol
Esfuerzo: low
Aceptación UI: automática
Rutas con revisión: backend/app/*, backend/migrations/*, backend/alembic.ini, frontend/src/api.ts, frontend/src/api/*, frontend/src/contracts/*, shared/*, contracts/*, docs/contracts/*
Aviso: sí
Chat de revisión: chatgpt
Modelo fase 1: auto
Esfuerzo fase 1: auto
Modelo fase 2: auto
Esfuerzo fase 2: auto
Modelo fase 3: auto
Esfuerzo fase 3: auto
Modelo fase 4: auto
Esfuerzo fase 4: auto
Modelo fase 5: auto
Esfuerzo fase 5: auto
Política de cierre: M09 conserva dos dictámenes completos e independientes OK. Desde M10, el cierre ordinario exige CI en verde (backend, frontend y Chromium cuando cambia la interfaz) y todos los criterios de aceptación cumplidos. La doble revisión independiente solo se exige si el módulo modifica migraciones de Alembic, contratos de API o permisos.
