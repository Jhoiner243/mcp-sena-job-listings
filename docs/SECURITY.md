# Seguridad y privacidad

## Qué se guarda y dónde

Todo está en `~/.sena-mcp/profiles/<perfil>/`, accesible solo para tu usuario del sistema.

| Dato | Protección |
|---|---|
| Contraseña y documento | **No se guardan ni se leen.** Los escribes en la página de Zajuna |
| Cookies de sesión | Cifradas con AES-256-GCM |
| Cursos, títulos, instrucciones, notas y comentarios | Cifrados con AES-256-GCM |
| Estados, fechas, códigos e identificadores | En claro, para poder consultarlos |
| Clave de cifrado | Llavero del sistema; si no está disponible, archivo con permisos `0600` |

No se guardan nombres de instructores ni de compañeros, ni tu nombre o correo. Los títulos o comentarios escritos por un instructor sí pueden contener datos personales.

## Lo que sale de tu equipo

1. **A Zajuna:** consultas con tu sesión.
2. **A tu proveedor de IA:** todo lo que devuelve una herramienta. Si usas un modelo en la nube, recibe tus notas y comentarios. Revisa su política antes de conectarlo.

El conector no envía telemetría.

## Controles

| Amenaza | Control |
|---|---|
| Acceso a otros sitios (SSRF) | Solo HTTPS a `zajuna.sena.edu.co`, con rutas permitidas; cada redirección se revalida |
| Acciones de escritura | Solo GET a páginas de consulta y POST a cuatro funciones AJAX de lectura. Se rechazan parámetros como `action` o `delete` |
| Robo de sesión al bajar documentos | Los PDF se piden sin cookies |
| Instrucciones ocultas en una actividad | Se eliminan código, texto oculto y caracteres invisibles; la respuesta advierte que es contenido no confiable |
| Acceso a datos de otro estudiante | Base y clave por perfil; ninguna herramienta acepta un perfil; una cuenta distinta se rechaza |
| Secretos en logs | Redacción de cookies, `sesskey`, correos y números de documento |
| Carga excesiva | Dos solicitudes a la vez, 350 ms entre ellas, reintentos acotados, parada ante un bloqueo |
| Historial indefinido | Historial, auditoría y elementos retirados se eliminan a los 365 días (configurable) |

## Límites conocidos

- La inyección de instrucciones **se reduce, no se elimina**: el asistente sigue leyendo textos de terceros. Por eso ninguna herramienta puede modificar Zajuna.
- Quien controle tu usuario del sistema puede usar el conector en tu nombre.
- La ventana de inicio de sesión es un navegador normal y no restringe la navegación. Solo se conservan cookies de Zajuna.
- Los perfiles separan datos, pero no sustituyen cuentas de usuario distintas en un equipo compartido.
- La sesión no se prolonga en segundo plano: respetar su vencimiento es intencional.

## Borrar tus datos

Pide a tu asistente cerrar la sesión y borrar los datos (`zajuna_logout` con `deleteData: true`), o elimina `~/.sena-mcp`. La clave del llavero se llama `sena-mcp` y puedes borrarla a mano.

## Protección de datos en Colombia

Orientación técnica basada en la [Ley 1581 de 2012](https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=49981). No es asesoría jurídica.

| Norma | Relación con el proyecto |
|---|---|
| Art. 2 | El régimen no cubre archivos de ámbito exclusivamente personal o doméstico. Podría aplicar al uso local y propio, pero si los datos se suministran a terceros hay que informar y pedir autorización |
| Art. 4 | Principios como legalidad, finalidad, libertad, seguridad y confidencialidad: se lee solo lo académico y se guarda cifrado |
| Art. 5 | Datos sensibles: el conector no los busca, pero un comentario podría contenerlos |
| Art. 7 | Protección reforzada de niños, niñas y adolescentes. **El SENA tiene aprendices menores de edad**: una modalidad centralizada necesita tratar este caso expresamente |
| Art. 8 y 9 | Derechos del titular y autorización previa e informada |
| Art. 17 y 18 | Deberes de responsables y encargados. Aplicarían a quien opere un servicio centralizado |
| Art. 19 | Autoridad: Superintendencia de Industria y Comercio |
| Art. 26 | Restricción de transferencias internacionales. Relevante si el proveedor de IA está fuera de Colombia |

Deben revisarse además las normas reglamentarias, en particular el Decreto 1377 de 2013, compilado en el Decreto 1074 de 2015 (no se consultó su texto para este documento). **Antes de distribuirlo o centralizarlo, pide una revisión jurídica.**

## Cadena de suministro (paquete npm)

- Este programa guarda una sesión de Zajuna, así que una versión maliciosa o comprometida sería grave. Por eso las instrucciones fijan la versión (`@0.1.1`) y no usan `latest`.
- El paquete publica solo `dist/`, la documentación y la licencia. `cheerio` va incluido en `dist/` con `css-what` ya corregido, porque los `overrides` de `package.json` no se aplican a quien instala el paquete. El resto de dependencias se instalan desde npm.
- `prepublishOnly` ejecuta tipos, pruebas, compilación y `test:dist` (versión, STDIO limpio y 28 herramientas con Node) antes de publicar.
- La clave local va en el llavero del sistema con `@napi-rs/keyring`, igual en Node y en Bun (lee las entradas que creó `Bun.secrets`). En macOS, la primera vez que otro programa (p. ej. Node tras usar Bun) la lee, el sistema pide permiso. Si no hay llavero, se usa un archivo `0600`. Si un perfil tiene datos cifrados y su clave no aparece, el programa se detiene en vez de crear otra clave que los dejaría ilegibles.
- Recomendado al publicar: activar 2FA en la cuenta de npm y, si se publica desde CI, usar `--provenance`.

## Escritura futura

Entregar trabajos, responder evaluaciones o participar en foros está fuera de alcance. Incorporarlo exigiría autorización del SENA, confirmación humana por acción y una nueva evaluación de riesgos.
