# Arquitectura

```
Cliente MCP ──STDIO──> server.ts ──> tools / resources / prompts
                                          │
                                   AcademicService   (frescura y avisos)
                          ┌───────────────┼────────────────┐
                  SynchronizationService  TaskService   DocumentService
                          │               │  (estados)     │  (PDF oficiales)
                      ZajunaApi ──────────┼────────────────┘
                   parser · selectors     │
                      ZajunaHttp      Repositorios ──> SQLite (un archivo por perfil)
                 cola · reintentos · UrlGuard
```

## Recorrido de una consulta

1. El cliente llama, por ejemplo, a `get_pending_tasks`.
2. `AcademicService` comprueba la antigüedad de los datos (30 minutos por defecto) y, si hace falta, sincroniza. Si tarda más de 45 segundos, responde con lo guardado y lo advierte.
3. `TaskService` combina actividad, entrega y hora actual, y clasifica cada tarea con `classify()`.
4. La respuesta incluye `dataStatus` y la procedencia de cada dato.

## Decisiones

- **El estado se calcula al consultar.** Se guarda lo que muestra Zajuna; que algo esté vencido depende de la hora.
- **Todo valor dudoso es `unknown`.** `overdue` exige que Zajuna confirme que no hay entrega.
- **«No observado» no es «vacío».** Si una página no muestra un campo, se conserva el anterior.
- **Nada se borra al desaparecer.** Se marca como retirado y queda en el historial.
- **Sincronización por curso.** Unas 5 solicitudes por curso más una por cuestionario abierto. Un curso que falla no detiene a los demás. Sesión vencida o bloqueo sí detienen todo.
- **El navegador solo inicia sesión.** Las lecturas usan HTTP, más ligero y más fácil de limitar.

## Datos

`courses`, `activities`, `evidences`, `submissions` (una fila por intento observado), `changes`, `sync_runs`, `audit` y `meta`. El contenido va cifrado en `payload`; quedan en claro identificadores, códigos de evidencia, tipos, estados y fechas. Las guías oficiales, que son públicas, se guardan sin cifrar.

## Procedencia

`source` vale `authorized_web_api` (AJAX) o `browser` (página HTML leída con la sesión del estudiante). `official_api` queda reservado para una futura integración del SENA. Fase, ficha y competencia se deducen de nombres y secciones, y por eso van como `inferred` con su texto de origen.

## Modalidad centralizada (solo diseño, sin implementar)

Requiere, como mínimo:

- Acuerdo con el SENA y token por usuario emitido por su Moodle. **No** guardar contraseñas ni cookies de aprendices en un servidor.
- Transporte HTTP de MCP con OAuth, e identidad tomada siempre del token, nunca de un parámetro.
- PostgreSQL con seguridad por fila y clave de cifrado por usuario en un gestor de claves.
- Consentimiento, retención, supresión y auditoría conforme a la Ley 1581 de 2012.

Pueden reutilizarse `domain/`, los parsers, `TaskService` y el planificador. Cambian los repositorios y la autenticación.
