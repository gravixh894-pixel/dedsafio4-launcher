
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$headers = @{
    "User-Agent" = "EstebanModpackDownloader/1.0"
}

$game = "1.21.1"
$loader = "fabric"

if (Test-Path ".\modpack\mods") {
    $destination = ".\modpack\mods"
} else {
    $destination = ".\mods"
}

New-Item -ItemType Directory -Force -Path $destination | Out-Null

$projects = @(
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
    "modern-decorations-mod",
    "hide-experimental-warning"
)

$script:seen = @{}

function Install-Mod($project) {
    if ($script:seen.ContainsKey($project)) { return }
    $script:seen[$project] = $true

    Write-Host "`nBuscando: $project" -ForegroundColor Cyan

    try {
        $url = "https://api.modrinth.com/v2/project/$project/version?loaders=%5B%22$loader%22%5D&game_versions=%5B%22$game%22%5D"

        $versions = Invoke-RestMethod -Uri $url -Headers $headers

        if (!$versions -or $versions.Count -eq 0) {
            Write-Host "Sin version compatible: $project" -ForegroundColor Yellow
            return
        }

        $version = $versions | Where-Object {
            $_.version_type -eq "release"
        } | Select-Object -First 1

        if (!$version) {
            $version = $versions | Select-Object -First 1
        }

        $file = $version.files | Where-Object {
            $_.primary -eq $true
        } | Select-Object -First 1

        if (!$file) {
            $file = $version.files | Select-Object -First 1
        }

        if (!$file) { return }

        $path = Join-Path $destination $file.filename

        if (!(Test-Path $path)) {
            Invoke-WebRequest -Uri $file.url -OutFile $path -Headers $headers
            Write-Host "Descargado: $($file.filename)" -ForegroundColor Green
        } else {
            Write-Host "Ya existe: $($file.filename)" -ForegroundColor Gray
        }

        foreach ($dep in $version.dependencies) {
            if ($dep.dependency_type -eq "required" -and $dep.project_id) {
                Install-Mod $dep.project_id
            }
        }
    }
    catch {
        Write-Host "No se pudo descargar: $project" -ForegroundColor Red
    }
}

foreach ($project in $projects) {
    Install-Mod $project
}

Write-Host "`nDESCARGAS FINALIZADAS" -ForegroundColor Green
Write-Host "Carpeta: $destination"
Read-Host "Presiona ENTER para cerrar"
