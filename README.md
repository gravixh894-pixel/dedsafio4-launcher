# Dedsafio 4 Launcher

Launcher del evento **Dedsafio 4** de **LJJ Studios**. Instala y abre Minecraft 1.21.1 con Fabric, descarga los mods del evento y deja al jugador entrar con su cuenta de Microsoft o con un nombre sin premium.

![Vista del launcher](assets/preview.png)

![Pestaña de skins](assets/preview-skins.png)

## Qué hace

- Descarga Java 21 por su cuenta (Eclipse Temurin), así nadie tiene que instalarlo.
- Instala el último Fabric Loader estable para 1.21.1, o la versión fija que pongas en la configuración.
- Sincroniza los mods del evento desde un archivo JSON publicado en internet. Los mods que cada jugador agregue a mano no se tocan.
- Pestaña de skins con vista 3D: se suben desde un archivo, un enlace o copiando la de un jugador premium.
- Cuentas premium (Microsoft) y no premium. El token de Microsoft se guarda cifrado con el llavero del sistema.
- Puede meter al jugador directo al servidor del evento al abrir el juego.
- Ajustes de RAM, resolución, pantalla completa y argumentos de Java.
- Todo el juego vive en su propia carpeta (`.dedsafio4`), separada del `.minecraft` normal.

## Requisitos para desarrollar

- [Node.js](https://nodejs.org) 20 o superior

```bash
npm install
npm start
```

## Configurar el evento

Todo se cambia en `config/launcher.json`:

| Campo | Para qué sirve |
|---|---|
| `serverAddress` | IP del servidor, por ejemplo `play.dedsafio4.net` o `123.45.67.89:25565`. Vacío = no entra directo. |
| `modpackManifestUrl` | URL del JSON con la lista de mods. Vacío = no descarga mods. |
| `fabricLoader` | `latest` o una versión fija como `0.16.14`. Conviene fijarla cuando arranque el evento. |
| `defaultRamGb` | RAM que se asigna la primera vez. |
| `news` | Mensajes que rotan en el panel de abajo. |

### Lista de mods

Copia `modpack.example.json`, pon los mods reales y súbelo a algún lugar con enlace directo (un release de GitHub, un Gist "raw", tu hosting). Pega ese enlace en `modpackManifestUrl`.

Cada mod lleva `file` (nombre del .jar), `url` (descarga directa) y opcionalmente `sha1`. Si pones el `sha1`, el launcher comprueba que el archivo llegó bien y lo vuelve a bajar si alguien lo modificó. Para sacarlo:

```bash
shasum -a 1 archivo.jar      # macOS / Linux
certutil -hashfile archivo.jar SHA1   # Windows
```

Cuando cambies la lista, sube la nueva versión del JSON y los jugadores la reciben la próxima vez que le den a Jugar. Los mods que quites de la lista se borran de su carpeta.

## Skins

- **Con cuenta de Microsoft** la skin se sube al perfil del jugador con la API de Mojang, igual que desde minecraft.net. La ve todo el mundo en cualquier servidor.
- **Sin premium** el launcher instala [CustomSkinLoader](https://modrinth.com/mod/customskinloader) desde Modrinth la primera vez que se juega con una skin puesta, y copia la skin a `.dedsafio4/CustomSkinLoader/LocalSkin/skins/<nombre>.png`. También deja LocalSkin primero en la lista de carga, para que si el nombre coincide con una cuenta premium no aparezca la skin de esa cuenta. En este modo el tipo de brazos lo detecta el mod a partir de la imagen.

Las skins que sube cada jugador se guardan en la carpeta de datos del launcher (`skins/`), con un máximo de 24.

## Cambiar el aspecto

- **Video de fondo:** `assets/background.mp4`. Conviene que sea H.264 a 1080p, porque HEVC no se reproduce en todos los Windows. Para convertir uno nuevo:
  ```bash
  ffmpeg -i video.mp4 -an -vf "scale=1920:-2,fps=30" -c:v libx264 -crf 23 -preset veryfast -movflags +faststart assets/background.mp4
  ```
  `assets/background-poster.jpg` es el cuadro que se ve mientras carga el video.
- **Logo:** `assets/logo.png` con fondo transparente. El ícono de la app es `build/icon.png` (1024×1024).
- **Colores:** las variables están al principio de `src/styles.css`.
- **Captura de prueba:** `LAUNCHER_SNAPSHOT=captura.png npm start` abre el launcher, guarda una imagen y se cierra. Agrega `LAUNCHER_PAGE=skins` o `settings` para otra pestaña.

## Generar el instalador

```bash
npm run dist:win   # Windows: dist/Dedsafio4-Launcher-Setup-x.y.z.exe
npm run dist:mac   # macOS:   dist/Dedsafio4-Launcher-x.y.z-arm64.dmg y -x64.dmg
```

El instalador de Windows se genera mejor desde Windows y el de Mac desde una Mac. Sin firma de código, Windows SmartScreen mostrará "Editor desconocido" (los jugadores dan a *Más información → Ejecutar de todas formas*) y en macOS hay que abrirlo con clic derecho → Abrir la primera vez.

## Estructura

```
main.js              proceso principal: ventana, ajustes, lanzamiento
preload.js           puente seguro entre la interfaz y el proceso principal
lib/java.js          descarga de Java 21
lib/fabric.js        perfil de Fabric Loader
lib/modpack.js       sincronización y lista de mods
lib/auth.js          Microsoft y no premium
lib/skins.js         biblioteca de skins, Mojang y CustomSkinLoader
src/                 interfaz (HTML, CSS, JS, fuentes pixel, visor 3D)
assets/              logo, video de fondo y su póster
config/launcher.json configuración del evento
```

## Créditos

Hecho por LJJ Studios. Usa [minecraft-launcher-core](https://github.com/Pierce01/MinecraftLauncher-core), [msmc](https://github.com/Hanro50/MSMC), [skinview3d](https://github.com/bs-community/skinview3d) y las fuentes Silkscreen y Pixelify Sans (licencia OFL).

Minecraft es marca de Mojang Studios. Este launcher no es un producto oficial de Mojang ni de Microsoft.
