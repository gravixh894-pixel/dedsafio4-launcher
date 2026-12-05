// Revisa el equipo del jugador y da recomendaciones sencillas para el modpack.
const os = require('os');
const { app } = require('electron');

async function checkSystem() {
  const totalGb = os.totalmem() / 1024 ** 3;
  const cpus = os.cpus() || [];
  let gpu = '';
  try {
    const info = await app.getGPUInfo('basic');
    const dev = (info.gpuDevice || []).find((d) => d.active) || (info.gpuDevice || [])[0];
    if (dev) gpu = [dev.vendorString, dev.deviceString].filter(Boolean).join(' ') || `vendor 0x${dev.vendorId.toString(16)} · device 0x${dev.deviceId.toString(16)}`;
    else if (info.auxAttributes && info.auxAttributes.glRenderer) gpu = info.auxAttributes.glRenderer;
  } catch { /* sin datos de gráfica */ }

  const tips = [];
  let level = 'good';
  if (totalGb < 6) { level = 'bad'; tips.push('Tienes menos de 6 GB de RAM. Pon 3 GB en Memoria, cierra el navegador antes de jugar y baja la distancia de renderizado a 6.'); }
  else if (totalGb < 10) { if (level === 'good') level = 'ok'; tips.push('Con tu RAM lo ideal es dejar 4 a 5 GB para el juego en Memoria.'); }
  if (cpus.length && cpus.length < 4) { level = level === 'bad' ? 'bad' : 'ok'; tips.push('Tu procesador tiene pocos núcleos. Baja la distancia de simulación a 5 y evita grabar mientras juegas.'); }
  if (/intel.*(hd|uhd)|microsoft basic|llvmpipe|swiftshader/i.test(gpu)) { level = level === 'bad' ? 'bad' : 'ok'; tips.push('Usas gráficos integrados. Juega en ventana a 1280×720, con nubes y sombras apagadas.'); }
  if (!tips.length) tips.push('Tu equipo está bien para el Dedsafio 4. Puedes dejar 6 GB de RAM y la configuración normal.');

  return {
    level,
    ramGb: Math.round(totalGb * 10) / 10,
    freeGb: Math.round((os.freemem() / 1024 ** 3) * 10) / 10,
    cpu: cpus[0] ? `${cpus[0].model.trim()} · ${cpus.length} hilos` : 'Desconocido',
    gpu: gpu || 'No se pudo leer',
    os: `${os.type()} ${os.release()} (${os.arch()})`,
    tips,
  };
}

module.exports = { checkSystem };
