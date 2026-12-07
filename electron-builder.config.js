// Configuración del instalador. El repositorio donde se publican las
// actualizaciones se toma de config/launcher.json ("updateRepo").
const launcher = require('./config/launcher.json');

const [owner, repo] = String(launcher.updateRepo || '').split('/');

module.exports = {
  appId: 'com.ljjstudios.dedsafio4launcher',
  productName: 'Dedsafio 4 Launcher',
  files: ['main.js', 'preload.js', 'lib/**', 'src/**', 'assets/**', 'config/**', 'defaults/**', 'build/icon.png', 'package.json'],
  // Los mods ya no van dentro del instalador: el launcher los descarga aparte
  // (ver lib/mods.js y .github/workflows/mods.yml).
  directories: { output: 'dist', buildResources: 'build' },
  publish: [{ provider: 'github', owner, repo, releaseType: 'release' }],
  win: { target: [{ target: 'nsis', arch: ['x64'] }], icon: 'build/icon.png' },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    shortcutName: 'Dedsafio 4',
    artifactName: 'Dedsafio4-Launcher-Setup-${version}.${ext}',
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
    artifactName: 'Dedsafio4-Launcher-${version}-${arch}.${ext}',
  },
  dmg: { artifactName: 'Dedsafio4-Launcher-${version}-${arch}.${ext}' },
  linux: { target: ['AppImage'], icon: 'build/icon.png' },
};
