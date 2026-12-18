# Causa raíz por archivo (estabilización confirmada)

| Archivo | Causa raíz | Fix |
| --- | --- | --- |
| content_detail_screen.dart | Preview `cover` recortaba marca; fricción | `contain`, carrusel, timeout, reorder UI |
| content_create_screen.dart | Doble submit; álbum sin batchKey | `_busy`, batchKey estable, mensajes |
| shell/session | Resume sin revalidar | lifecycle + resumeFromBackground |
| api_client/models | Contratos álbum/actions | batchKey, media update, disposition |
| content-publish.ts | Dry-run omitía Graph; álbum | path live + carousel/attached_media |
| content-meta.ts | Sim sin snapshot de body | registra children/attached_media |
| control-intake.ts | Álbum sin idempotencia batchKey | claim/replay; copy from context template |
| control-service.ts | Replay/incierto incompletos | claim receipt; block uncertain publish |
| content-multi-photo.ts | Orden multi-foto | listOrderedBrandedFeeds |
| jobs/.../media | Sin reorder API | POST order + clear approval |
| service-request-disposition.ts | Flujos solicitud incompletos en API | reject/cancel/info/reopen/security/notify |
| control-dev/sim | Escenarios Graph | fail/uncertain/ok + list calls |
