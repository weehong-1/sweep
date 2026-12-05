# Builds the Chromium extension and packs it as the .zip the Chrome Web Store
# takes: store\sweep-chromium-<version>.zip, with manifest.json at the top level.
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
& (Join-Path $root 'build.ps1')

$dist = Join-Path $root 'dist\chromium'
$version = (Get-Content -Raw (Join-Path $dist 'manifest.json') | ConvertFrom-Json).version
$store = Join-Path $root 'store'
New-Item -ItemType Directory -Force $store | Out-Null
$zip = Join-Path $store "sweep-chromium-$version.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
# Not Compress-Archive: in Windows PowerShell 5.1 it stores paths with
# backslashes (icons\16.png), which breaks the zip format and can make the store
# reject the package or miss files in folders. Write forward slashes ourselves.
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$archive = [System.IO.Compression.ZipFile]::Open($zip, 'Create')
try {
    Get-ChildItem $dist -Recurse -File | ForEach-Object {
        $name = $_.FullName.Substring($dist.Length + 1).Replace('\', '/')
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $_.FullName, $name, 'Optimal') | Out-Null
    }
} finally {
    $archive.Dispose()
}
"Packed $zip ($([math]::Round((Get-Item $zip).Length / 1KB, 1)) KB)"
