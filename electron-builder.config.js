// Configuración del instalador. El repositorio donde se publican las
// actualizaciones se toma de config/launcher.json ("updateRepo").
const launcher = require('./config/launcher.json');

const [owner, repo] = String(launcher.updateRepo || '').split('/');

module.exports = {
  appId: 'com.ljjstudios.dedsafio4launcher',
  productName: 'LJJ Client',
  // El .exe conserva su nombre de antes para que las actualizaciones
  // reemplacen el mismo programa y no dejen accesos directos rotos.
  executableName: 'Dedsafio 4 Launcher',
  files: ['main.js', 'preload.js', 'lib/**', 'src/**', 'assets/**', 'config/**', 'defaults/**', 'build/icon.png', 'package.json'],
  // Los mods ya no van dentro del instalador: el launcher los descarga aparte
  // (ver lib/mods.js y .github/workflows/mods.yml).
  directories: { output: 'dist', buildResources: 'build' },
  publish: [{ provider: 'github', owner, repo, releaseType: 'release' }],
  // nsis: instalador completo (~120 MB), el que usan las actualizaciones automáticas.
  // nsis-web: instalador chiquito (~1 MB) para mandar por Discord; al abrirlo baja
  // el resto del launcher desde el release de GitHub (queda en dist/nsis-web/).
  win: { target: [{ target: 'nsis', arch: ['x64'] }, { target: 'nsis-web', arch: ['x64'] }], icon: 'build/icon.png' },
  nsisWeb: { artifactName: 'LJJ-Client-Web-Setup-${version}.${ext}' },
  nsis: {
    oneClick: false,
    // Sin pantalla de elegir carpeta: así todo el instalador queda negro.
    allowToChangeInstallationDirectory: false,
    shortcutName: 'LJJ Client',
    uninstallDisplayName: 'LJJ Client',
    artifactName: 'LJJ-Client-Setup-${version}.${ext}',
    // Diseño del instalador: negro con barra naranja (build/installer.nsh),
    // imagen lateral, encabezado e iconos.
    include: 'build/installer.nsh',
    installerSidebar: 'build/installerSidebar.bmp',
    uninstallerSidebar: 'build/installerSidebar.bmp',
    installerHeader: 'build/installerHeader.bmp',
    installerIcon: 'build/installerIcon.ico',
    uninstallerIcon: 'build/installerIcon.ico',
    language: '3082',
    installerLanguages: ['es_ES'],
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    runAfterFinish: true,
  },
  mac: {
    // dmg para instalar a mano; zip lo usa el sistema de actualizaciones.
    target: [{ target: 'dmg', arch: ['arm64', 'x64'] }, { target: 'zip', arch: ['arm64', 'x64'] }],
    icon: 'build/icon.png',
    category: 'public.app-category.games',
    // Sin cuenta de desarrollador de Apple: firma "ad-hoc". Así abre en Macs
    // con chip M1/M2/M3 (sin firma macOS dice que la app está dañada).
    identity: '-',
    hardenedRuntime: false,
    gatekeeperAssess: false,
    artifactName: 'LJJ-Client-${version}-${arch}.${ext}',
  },
  dmg: { artifactName: 'LJJ-Client-${version}-${arch}.${ext}' },
  linux: { target: ['AppImage'], icon: 'build/icon.png' },
};
