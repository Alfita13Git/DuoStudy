# Fase 3 — Aceptar y hacer commit

1. Comprueba cada criterio de aceptación con evidencia reproducible. Si queda algún criterio pendiente, registra el motivo en la ficha y para antes del commit.
2. Actualiza `docs/modules/Mxx.md` con el resultado, las pruebas ejecutadas, las limitaciones y la modalidad de aceptación. Si el usuario aprobó la interfaz en navegador, conserva el frontend aprobado.
3. En modalidad automática, el ejecutor corre primero el guion de navegador y entrega el resultado a la sesión de fase 3. Usa esa evidencia en la ficha y conserva el candidato comprobado. Añade una única línea literal `Revisión externa: sí` si el cambio toca datos, contratos de API o reglas de negocio. En los demás casos usa `Revisión externa: no`. El ejecutor puede forzar la revisión según las rutas del diff.
4. Si todos los criterios se cumplen, escribe `Mxx: …` como asunto en la primera línea de tu informe final. El ejecutor verifica las pruebas y crea el commit local con los cambios autorizados del módulo.
