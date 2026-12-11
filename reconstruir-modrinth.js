
const fs = require("fs");

const file = "modpack/modrinth.json";

if (!fs.existsSync(file)) {
    throw new Error("No se encuentra modrinth.json");
}

// Crear copia de seguridad
const backup = file + ".backup-" + Date.now();
fs.copyFileSync(file, backup);

// Leer el documento original
let raw = fs.readFileSync(file, "utf8");

// Reparar la entrada de Vic's Point Blank
raw = raw.replace(
    /^(\s*"vics-point-blank"\s*:\s*")[\s\S]*?(?=\r?\n\s*})/m,
    '$1pointblank-fabric-1.21-2.2.0.jar"'
);

// Comprobar y recuperar la estructura original
const data = JSON.parse(raw);

if (!Array.isArray(data.mods) || !data.versions) {
    throw new Error("La estructura original no es la esperada");
}

// Reconstruir la lista de mods
data.mods = [
    "fabric-api",
    "customskinloader",
    "pehkui",
    "h1E7sQNL",
    "trashslot",
    "balm",
    "plasmo-voice",
    "explosive-enhancement",
    "betterf3",
    "cloth-config",
    "cubes-without-borders",
    "immersive-hotbar",
    "yacl",
    "immersive-ui",
    "shatterbyte-lib",
    "loot-beams-up",
    "item-borders",
    "sodium",
    "xaeros-world-map",
    "macaws-furniture",
    "pick-up-notifier",
    "worldedit",
    "attributefix",
    "badoptimizations",
    "lithium",
    "chat-heads",
    "chatanimation",
    "chunky",
    "clumps",
    "entityculling",
    "ferrite-core",
    "immediatelyfast",
    "just-zoom",
    "iris",
    "particular",
    "servercore",
    "schunks",
    "lambdynamiclights",
    "spark",
    "immersive-paintings",
    "farmhouse-decorations",
    "lets-do-furniture",
    "immersive-furniture",
    "macaws-doors",
    "macaws-holidays",
    "lettermod",
    "not-enough-animations",
    "packet-fixer",
    "vics-point-blank",
    "modern-decorations-mod",
    "hide-experimental-warning"
];

// Conservar todas las versiones originales
const output = JSON.stringify(data, null, 2) + "\n";

// Guardar únicamente después de validar
JSON.parse(output);
fs.writeFileSync(file, output, "utf8");

console.log("MODRINTH.JSON RECONSTRUIDO");
console.log("Mods:", data.mods.length);
console.log("Versiones conservadas:", Object.keys(data.versions).length);
console.log("Copia de seguridad:", backup);
