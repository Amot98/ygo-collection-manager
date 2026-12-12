# Builds — and on request publishes — a release of ygo, on this machine (there is no CI, by
# choice: D13).
#
#   scripts/release.ps1                  checks and tests everything, builds the signed installer,
#                                        the portable zip, latest.json and the release notes
#                                        (app/release-notes/{fr,en}/<version>.md, written before)
#   scripts/release.ps1 -Publish         ...then creates the GitHub release v<version> with them,
#                                        and deletes the older releases (their tags are kept)
#   scripts/release.ps1 -SkipTests       build only, for trying an installer (refuses -Publish)
#
# The version is the workspace Cargo.toml's (bump it with `node scripts/set-version.mjs 1.0.1`),
# and app/release-notes/{fr,en}/<version>.md hold what changed for the user.
# The updater signing key lives outside the repository, in ~/.tauri/ygo-updater.key (or the path
# in YGO_UPDATER_KEY); it is never committed. Publishing needs `gh auth login` once.

param(
    [switch]$Publish,
    [switch]$SkipTests,
    [string]$Repository = 'Amot98/ygo-collection-manager'
)

$ErrorActionPreference = 'Stop'
if ($Publish -and $SkipTests) { throw 'A release is only published after every check passed: drop -SkipTests.' }

function Invoke-Checked([string]$what, [scriptblock]$command) {
    # Native tools write progress to stderr; under Stop, Windows PowerShell would treat it as a failure.
    $ErrorActionPreference = 'Continue'
    & $command
    if ($LASTEXITCODE -ne 0) { throw "$what failed" }
}

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
Push-Location $root
try {
    $version = (node scripts/check-version.mjs) -replace '^version: ', ''
    if ($LASTEXITCODE -ne 0) { throw 'version check failed' }
    $tag = "v$version"
    Write-Host "ygo $version"

    $keyPath = if ($env:YGO_UPDATER_KEY) { $env:YGO_UPDATER_KEY } else { Join-Path $env:USERPROFILE '.tauri\ygo-updater.key' }
    if (-not (Test-Path $keyPath)) {
        throw "No updater signing key at $keyPath. Generate one with ``npx tauri signer generate -w $keyPath`` and put its .pub content in src-tauri/tauri.conf.json (plugins.updater.pubkey). Keep the key safe: installed copies only accept updates signed with it."
    }

    if ($Publish) {
        Invoke-Checked 'gh (run `gh auth login` once)' { gh auth status }
        if (git status --porcelain) { throw 'The working tree has uncommitted changes: a release is built from a commit.' }
        if (git tag --list $tag) { throw "Tag $tag already exists: bump the version first." }
    }

    Push-Location app
    try {
        Invoke-Checked 'npm ci' { npm ci --no-fund --no-audit }
        if (-not $SkipTests) { Invoke-Checked 'front checks (npm run check)' { npm run check } }
    } finally { Pop-Location }

    if (-not $SkipTests) {
        Invoke-Checked 'cargo fmt (run `cargo fmt --all`)' { cargo fmt --all --check }
        Invoke-Checked 'clippy' { cargo clippy --workspace --all-targets -- -D warnings }
        Invoke-Checked 'cargo test' { cargo test --workspace }
    }

    # Signed updater artifacts: the key is read from the file, never echoed.
    $env:TAURI_SIGNING_PRIVATE_KEY = Get-Content -Raw $keyPath
    $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ''
    try {
        Invoke-Checked 'tauri build' { npx tauri build }
    } finally {
        Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY, Env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
    }

    if (-not $SkipTests) {
        Push-Location app
        try { Invoke-Checked 'smoke tests on the built application' { npm run test:app } } finally { Pop-Location }
    }

    $bundle = Join-Path $root 'target\release\bundle'
    $installerName = "ygo_${version}_x64-setup.exe"
    $installer = Join-Path $bundle "nsis\$installerName"
    $signature = "$installer.sig"
    foreach ($file in $installer, $signature) { if (-not (Test-Path $file)) { throw "missing $file" } }

    $out = Join-Path $bundle "release-$version"
    New-Item -ItemType Directory -Force $out | Out-Null
    Copy-Item $installer, $signature $out
    $portable = Join-Path $out "ygo_${version}_x64-portable.zip"
    Compress-Archive -Force -Path (Join-Path $root 'target\release\ygo.exe') -DestinationPath $portable

    # Release notes: app/release-notes/{fr,en}/<version>.md, the same text Paramètres › Nouveautés
    # shows (check-version.mjs has refused a version without both). French first, a `---` line, then
    # English: the update banner splits latest.json's notes on that line (updateNotes, notes.ts).
    function Read-Notes([string]$language) {
        $text = [System.IO.File]::ReadAllText((Join-Path $root "app/release-notes/$language/$version.md"))
        ([regex]::Replace($text, '<!--[\s\S]*?-->', '')).Trim()
    }
    $userNotes = (Read-Notes 'fr') + "`n`n---`n`n" + (Read-Notes 'en')
    $notes = @(
        "## ygo $version",
        '',
        $userNotes,
        '',
        "Installation : [docs/INSTALL.md](https://github.com/$Repository/blob/$tag/docs/INSTALL.md) — installeur par utilisateur, sans administrateur ; Windows SmartScreen avertit car l'installeur n'est pas signé."
    ) -join "`n"
    $notesFile = Join-Path $out 'notes.md'
    # UTF-8 without BOM: the updater parses latest.json strictly, and gh shows notes as written.
    $utf8 = New-Object System.Text.UTF8Encoding $false
    [System.IO.File]::WriteAllText($notesFile, $notes, $utf8)

    # The manifest every installed copy reads (plugins.updater.endpoints in tauri.conf.json).
    $manifest = [ordered]@{
        version   = $version
        notes     = $userNotes
        pub_date  = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
        platforms = [ordered]@{
            'windows-x86_64' = [ordered]@{
                signature = (Get-Content -Raw $signature).Trim()
                url       = "https://github.com/$Repository/releases/download/$tag/$installerName"
            }
        }
    }
    $latest = Join-Path $out 'latest.json'
    [System.IO.File]::WriteAllText($latest, ($manifest | ConvertTo-Json -Depth 5), $utf8)

    Write-Host "Release files in $out :"
    Get-ChildItem $out | ForEach-Object { Write-Host ("  {0} ({1:N1} MB)" -f $_.Name, ($_.Length / 1MB)) }

    if ($Publish) {
        $commit = git rev-parse HEAD
        Invoke-Checked 'gh release create' {
            gh release create $tag (Join-Path $out $installerName) (Join-Path $out "$installerName.sig") $portable $latest `
                --repo $Repository --target $commit --title "ygo $version" --notes-file $notesFile
        }
        Write-Host "Published: https://github.com/$Repository/releases/tag/$tag"
        # Only the newest release is kept: installed copies read releases/latest/download/latest.json
        # and jump straight to it. Older releases are deleted, their tags kept (notes link to them).
        $older = gh release list --repo $Repository --limit 1000 --json tagName --jq '.[].tagName' |
            Where-Object { $_ -and $_ -ne $tag }
        foreach ($old in $older) {
            Invoke-Checked "gh release delete $old" { gh release delete $old --repo $Repository --yes }
            Write-Host "Deleted release $old (tag kept)"
        }
        $visibility = gh repo view $Repository --json visibility --jq .visibility
        if ($visibility -ne 'PUBLIC') {
            Write-Warning "$Repository is ${visibility}: only its collaborators can download this release, and installed copies cannot read latest.json to update themselves. Make the repository public, or publish to a public releases-only repository (-Repository) whose URL is in plugins.updater.endpoints."
        }
    } else {
        Write-Host 'Not published (add -Publish to create the GitHub release).'
    }
} finally { Pop-Location }
