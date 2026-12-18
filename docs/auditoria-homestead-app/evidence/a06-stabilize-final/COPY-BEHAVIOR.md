# Copy from AI context — comportamiento real

- **Generador:** `rewriteCopyOnly` (`src/lib/content-openai.ts`) vía `controlCopyFromContext`.
- La nota del operador es **orientación**; no se publica literalmente como caption.
- **Aislado:** el generador responde con `isolatedCopyFallback` → `usedFallback` + `needsReview`.
- **Fallback plantilla:** si el modelo falla → prompt `control-template-fallback` + `needsReview`.
- **Ediciones manuales:** `save_copy` conserva el texto hasta regenerar.
- Sin visión de fotos en Control intake.

No llamar a la plantilla "generación IA" sin marcar revisión.
