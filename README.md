# Logemys

Un juego de cartas para mirar tu semana: seis mazos al día, unos 30 segundos.
Prototipo web móvil para calibrar el sistema de puntaje con un grupo pequeño de probadores.

**Abrir la app:** https://nilrainfinity.github.io/logemys/

## Cómo instalarla en el celular

- **Android (Chrome):** abre el enlace → menú ⋮ → *Instalar app* o *Agregar a la pantalla principal*.
- **iPhone (Safari):** abre el enlace → botón Compartir → *Agregar a inicio*.

Queda con ícono propio y funciona sin conexión.

## Privacidad

- Las respuestas se guardan solo en el celular de cada persona. No hay servidor ni base de datos.
- Los datos salen únicamente si la persona usa *Mis datos → Enviar CSV* y decide a quién enviarlos.
- Cada probador se identifica con un apodo y un código generado en su celular, no con su nombre real.
- Logemys orienta; no diagnostica ni reemplaza a un profesional.

## Estructura

| Archivo | Contenido |
|---|---|
| `index.html` | Interfaz y estilos |
| `app.js` | Pantallas, motor de cálculo, racha, retos y exportación |
| `catalogo.json` | Mazos, cartas, parámetros, retos, mensajes y líneas de ayuda |
| `sw.js` | Funcionamiento sin conexión |
| `manifest.webmanifest` | Datos para instalar la app |

## Licencia

© 2026 Arlington Fernando Martínez Quintero. **Todos los derechos reservados.**
Este repositorio es visible públicamente, pero no concede ningún permiso de uso, copia ni modificación. Ver [LICENSE](LICENSE).
