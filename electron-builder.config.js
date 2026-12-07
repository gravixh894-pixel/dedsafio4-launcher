// Configuración del instalador. El repositorio donde se publican las
// actualizaciones se toma de config/launcher.json ("updateRepo").
const launcher = require('./config/launcher.json');

const [owner, repo] = String(launcher.updateRepo || '').split('/');

module.exports = {
  appId: 'com.ljjstudios.dedsafio4launcher',
  productName: 'Peaksafio 1 Launcher',
  // El .exe conserva su nombre de antes para que las actualizaciones
  // reemplacen el mismo programa y no dejen accesos directos rotos.
  executableName: 'Dedsafio 4 Launcher',
  files: ['main.js', 'preload.js', 'lib/**', 'src/**', 'assets/**', 'config/**', 'defaults/**', 'build/icon.png', 'package.json'],
  // Los mods ya no van dentro del instalador: el launcher los descarga aparte
  // (ver lib/mods.js y .github/workflows/mods.yml).
  directories: { output: 'dist', buildResources: 'build' },
  publish: [{ provider: 'github', owner, repo, releaseType: 'release' }],
  win: { target: [{ target: 'nsis', arch: ['x64'] }], icon: 'build/icon.png' },
  nsis: {
    oneClick: false,
    // Sin pantalla de elegir carpeta: así todo el instalador queda negro.
    allowToChangeInstallationDirectory: false,
    shortcutName: 'Peaksafio 1',
    uninstallDisplayName: 'Peaksafio 1 Launcher',
    artifactName: 'Peaksafio1-Launcher-Setup-${version}.${ext}',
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
    artifactName: 'Peaksafio1-Launcher-${version}-${arch}.${ext}',
  },
  dmg: { artifactName: 'Peaksafio1-Launcher-${version}-${arch}.${ext}' },
  linux: { target: ['AppImage'], icon: 'build/icon.png' },
};
