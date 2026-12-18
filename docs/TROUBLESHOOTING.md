# Problemas comunes

Empieza siempre por:

```bash
npx -y @jhoiner243/sena-mcp@0.1.2 doctor
```

Añade `--detalle` para ver información técnica (sin contraseñas ni cookies).

| Mensaje o síntoma | Qué hacer |
|---|---|
| **No has iniciado sesión** | Ejecuta `npx -y @jhoiner243/sena-mcp@0.1.2 auth` o pide al asistente iniciar sesión |
| **La sesión de Zajuna expiró** | Es normal tras unos 30 minutos sin uso. Vuelve a entrar; tus datos guardados siguen ahí |
| **No se pudo abrir el navegador** | Instala Chrome o Edge, o ejecuta `npx -y @jhoiner243/sena-mcp@0.1.2 setup` |
| **La ventana se cerró antes de completar** | Repite el ingreso y espera a que se cierre sola |
| **Se agotó el tiempo para iniciar sesión** | Tienes 10 minutos. Auméntalo con `SENA_LOGIN_TIMEOUT_MINUTES` |
| **El perfil ya pertenece a otra cuenta** | Usa otro `SENA_PROFILE` |
| **Zajuna no respondió** | Comprueba que la página abre en tu navegador e inténtalo más tarde |
| **Zajuna rechazó la solicitud** | Espera unos minutos. No insistas: el conector se detiene a propósito |
| **Estructura que el conector no reconoce** | Zajuna cambió. No te fíes de los resultados hasta actualizar el conector; reporta la salida de `doctor` |
| **La información puede estar desactualizada** | Pide al asistente actualizar (`sync_now`) |
| **La actualización sigue en curso** | Espera un minuto y repite la pregunta |
| **No se pudieron leer los datos locales cifrados** | La clave cambió. Elimina `~/.sena-mcp` y vuelve a entrar |
| **macOS pide permiso para usar «sena-mcp» del llavero** | Pulsa «Permitir siempre». Pasa cuando abres con Node un perfil creado con Bun. Si no respondes en 45 s, el programa se detiene y lo explica |
| **`npx` ejecuta una versión vieja dentro de la carpeta del proyecto** | Peculiaridad de npm cuando el nombre del paquete coincide con el proyecto. Ejecútalo desde otra carpeta |
| **No aparecen las herramientas en el asistente** | Ejecuta `npx -y @jhoiner243/sena-mcp@0.1.2 install` y elige el asistente: escribe rutas completas. Después reinicia la app. Si sigue sin aparecer, reinicia el cliente y comprueba que encuentra `npx` (`which npx`; en Windows, `where npx`, y usa `npx.cmd` si hace falta). Si abre la aplicación desde el menú y no desde la terminal, puede no heredar tu PATH: usa la ruta completa de `npx` |

## Preguntas frecuentes

**¿Por qué un foro sale como «desconocido»?** Zajuna no muestra de forma fiable si participaste. Cuando tenga nota aparecerá como calificado.

**¿Por qué no coincide el número de tareas?** Las de fases que Zajuna aún no te muestra se cuentan aparte.

**Una tarea vencida, ¿ya no se puede entregar?** No necesariamente. Pregúntale a tu instructor.

**¿Por qué una tarea aprobada sigue como reabierta?** Porque así figura en Zajuna. Confirma con tu instructor si debes volver a entregar.
