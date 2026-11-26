# Fase 4 — Revisión externa

1. En modo autónomo, el ejecutor convoca dos lecturas nuevas a partir del rango exacto del candidato. Cada una utiliza su lente y el esquema solicitado. Las instrucciones siguientes corresponden al formato anterior. Revisa en una sesión nueva y de solo lectura cuando la ficha haya marcado revisión externa o el ejecutor la haya forzado por las rutas del diff.
2. Aplica el prompt de «Segunda revisión» de AGENTS.md al contexto, la ficha y el diff entre los commits indicados.
3. Empieza la respuesta con `OK` o `Hallazgos` en una línea independiente. Incluye hasta tres hallazgos numerados con archivo, impacto y reproducción.
4. Indica qué no pudiste comprobar. El ejecutor guarda la respuesta en `docs/reviews/Mxx.md`.
