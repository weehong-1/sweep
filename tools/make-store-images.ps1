# Builds Sweep and redraws the Chrome Web Store screenshots and promo tiles in
# store\images\en and store\images\zh_TW from the current build.
#   .\tools\make-store-images.ps1          both languages
#   .\tools\make-store-images.ps1 en       one language
# Needs Node 22 or newer and Google Chrome. Chrome opens briefly with a
# throwaway profile; your own profile is not touched.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
& (Join-Path $root 'build.ps1') | Out-Null
node (Join-Path $PSScriptRoot 'make-store-images.js') @args
if ($LASTEXITCODE -ne 0) { throw "make-store-images.js failed (exit code $LASTEXITCODE)." }
