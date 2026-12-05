# Dedsafio 4 Launcher

Launcher del evento **Dedsafio 4** de **LJJ Studios**. Instala y abre Minecraft 1.21.1 con Fabric, descarga los mods del evento y deja al jugador entrar con su cuenta de Microsoft o con un nombre sin premium.

![Vista del launcher](assets/preview.png)

![Pestaña de skins](assets/preview-skins.png)

## Qué hace

- Descarga Java 21 por su cuenta (Eclipse Temurin), así nadie tiene que instalarlo.
- Instala el último Fabric Loader estable para 1.21.1, o la versión fija que pongas en la configuración.
- Los mods del evento vienen dentro del launcher. Minecraft los carga desde la carpeta interna de la app y no usa la carpeta mods del jugador, así que nadie tiene que instalarlos ni puede agregar otros.
- Se actualiza solo: cuando publicas una versión nueva, aparece el botón Actualizar.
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
| `updateRepo` | Repositorio de GitHub donde se publican las versiones, en forma `usuario/repo`. **Cámbialo antes de publicar.** |
| `serverAddress` | IP del servidor, por ejemplo `play.dedsafio4.net` o `123.45.67.89:25565`. Vacío = no entra directo. |
| `fabricLoader` | `latest` o una versión fija como `0.16.14`. Conviene fijarla cuando arranque el evento. |
| `defaultRamGb` | RAM que se asigna la primera vez. |
| `news` | Mensajes que rotan en el panel de juego. |

## Mods

Los mods van en la carpeta `modpack/`. Todo `.jar` que esté ahí se empaqueta dentro del launcher y es lo único que carga Minecraft (el launcher le pasa `-Dfabric.modsFolder` apuntando a esa carpeta).

- **Mods de Modrinth:** agrega su nombre corto (el que sale en la URL de Modrinth) a `modpack/modrinth.json` y corre `npm run mods`. Baja la última versión para Fabric y la versión de Minecraft del evento, y reemplaza la anterior si había. Ya vienen Fabric API y CustomSkinLoader (este último hace falta para las skins sin premium).
- **Mods propios** (como Meteors): copia el `.jar` en `modpack/`.

Los jugadores no ven esta carpeta: en Windows queda dentro de la carpeta de instalación (`resources\modpack`) y en Mac dentro del paquete de la app. Ocultos no es lo mismo que imposibles de sacar; alguien que sepa buscar puede encontrarlos.

## Publicar una actualización

Una sola vez:

1. Crea el repositorio en GitHub y súbele este proyecto. Pon `usuario/repo` en `updateRepo`.
2. El repo de `updateRepo` tiene que ser **público**: los launchers de los jugadores descargan de ahí sin iniciar sesión. Si quieres que el código siga privado, crea un segundo repo público solo para las versiones (por ejemplo `dedsafio4-updates`), ponlo en `updateRepo` y agrega en el repo del código un secreto `RELEASE_TOKEN` con un token de GitHub que tenga permiso de escritura en el repo público.
3. Genera el primer instalador y repártelo a los jugadores (ver abajo).

Cada vez que cambies algo (mods, diseño, ajustes):

```bash
npm version patch          # 1.0.0 → 1.0.1 (crea la etiqueta v1.0.1)
git push --follow-tags     # GitHub compila Windows y Mac y publica el Release
```

Cuando termine la compilación (unos 10 minutos, se ve en la pestaña Actions de GitHub), a cada jugador que abra el launcher le aparece arriba el botón **ACTUALIZAR A v1.0.1**:

- **Windows:** descarga la versión nueva, se cierra y se abre actualizado.
- **Mac:** sin firma de Apple el sistema no deja que una app se reemplace sola, así que el botón abre la página de descarga y el jugador instala el `.dmg` encima. Con una cuenta de Apple Developer (99 USD al año) y la app firmada, se actualiza sola igual que en Windows.

Si no quieres usar GitHub Actions, también puedes publicar desde tu equipo con `GH_TOKEN=tu_token npm run release` (Windows se compila mejor desde Windows y Mac desde una Mac).

## LJJ Accounts

Cuentas para jugar sin premium. El jugador crea su cuenta en el launcher con nombre, correo y contraseña. Un nombre registrado solo lo puede usar su dueño:

- **En el launcher:** si el nombre ya tiene cuenta, pide la contraseña antes de abrir Minecraft. Cada vez que se juega, LJJ Accounts guarda la IP desde la que se jugó.
- **En el servidor:** el mod `server-mod` pregunta a LJJ Accounts, cuando alguien entra, si su nombre está registrado y si llega desde esa IP. Si no, lo saca.

Partes:

| Carpeta | Qué es |
|---|---|
| `accounts-service/` | El servicio (Cloudflare Workers + base de datos D1). Contraseñas con PBKDF2, bloqueo de 10 minutos tras 5 intentos fallidos, máximo 5 cuentas nuevas por conexión al día. |
| `lib/accounts.js`, `src/` | La parte del launcher. Habla con el servicio por IPv4 para que la IP coincida con la del juego. |
| `server-mod/` | Mod Fabric de servidor. GitHub lo compila solo (Actions → "Compilar mod de servidor" → Artifacts). |

Si `accountsUrl` está vacío en `config/launcher.json`, LJJ Accounts queda apagado y el launcher funciona como antes.

### Publicar el servicio (una vez)

```
cd accounts-service
npm install
npx wrangler login
npx wrangler d1 create ljj-accounts
```
Copia el `database_id` que muestra el último comando en `wrangler.toml`. Luego:
```
npm run db:init
npx wrangler secret put SERVER_KEY
npx wrangler deploy
```
`SERVER_KEY` es una clave larga que inventas tú (sirve `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"`). El último comando muestra la dirección del servicio (`https://ljj-accounts.<tu-subdominio>.workers.dev`); ponla en `accountsUrl` y publica una versión del launcher.

### Panel de administración

En `https://<dirección del servicio>/admin` hay un panel para ver las cuentas, buscarlas y, con un botón, desbloquearlas, quitarles la IP guardada, cerrarles las sesiones, cambiarles la contraseña o borrarlas. Se entra con una clave aparte, que se guarda una vez:
```
npx wrangler secret put ADMIN_KEY
npx wrangler deploy
```

### En el servidor de Minecraft

Pon el `.jar` de `ljj-accounts-server` y Fabric API en la carpeta `mods` del servidor. Al arrancar se crea `config/ljj-accounts.json`: completa `url` (la dirección del servicio) y `serverKey` (la misma `SERVER_KEY`). `requireAccount: true` obliga a todos a tener cuenta.

## Skins

- **Con cuenta de Microsoft** la skin se sube al perfil del jugador con la API de Mojang, igual que desde minecraft.net. La ve todo el mundo en cualquier servidor.
- **Sin premium** se usa [CustomSkinLoader](https://modrinth.com/mod/customskinloader), que viaja en `modpack/`. El launcher copia la skin a `.dedsafio4/CustomSkinLoader/LocalSkin/skins/<nombre>.png`. También deja LocalSkin primero en la lista de carga, para que si el nombre coincide con una cuenta premium no aparezca la skin de esa cuenta. En este modo el tipo de brazos lo detecta el mod a partir de la imagen.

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

Sin firma de código, Windows SmartScreen mostrará "Editor desconocido" (los jugadores dan a *Más información → Ejecutar de todas formas*) y en macOS hay que abrirlo con clic derecho → Abrir la primera vez.

## Estructura

```
main.js              proceso principal: ventana, ajustes, lanzamiento
preload.js           puente seguro entre la interfaz y el proceso principal
lib/java.js          descarga de Java 21
lib/fabric.js        perfil de Fabric Loader
lib/updater.js       botón Actualizar (GitHub Releases)
modpack/             mods del evento que van dentro del launcher
tools/fetch-mods.js  baja mods de Modrinth a modpack/
.github/workflows/   compila y publica cada versión nueva
lib/auth.js          Microsoft y no premium
lib/skins.js         biblioteca de skins, Mojang y CustomSkinLoader
src/                 interfaz (HTML, CSS, JS, fuentes pixel, visor 3D)
assets/              logo, video de fondo y su póster
config/launcher.json configuración del evento
```

## Créditos

Hecho por LJJ Studios. Usa [minecraft-launcher-core](https://github.com/Pierce01/MinecraftLauncher-core), [msmc](https://github.com/Hanro50/MSMC), [skinview3d](https://github.com/bs-community/skinview3d) y las fuentes Silkscreen y Pixelify Sans (licencia OFL).

Minecraft es marca de Mojang Studios. Este launcher no es un producto oficial de Mojang ni de Microsoft.
