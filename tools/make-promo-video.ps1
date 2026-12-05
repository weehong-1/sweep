# Builds Sweep and records the promo video (store\video\sweep-demo.mp4) and its
# background music (store\video\sweep-music.wav) from the current build.
# Needs Node 22 or newer and Google Chrome, which runs headless with a throwaway
# profile. Recording happens in real time, so it takes about a minute.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
& (Join-Path $root 'build.ps1') | Out-Null
node (Join-Path $PSScriptRoot 'make-promo-video.js')
if ($LASTEXITCODE -ne 0) { throw "make-promo-video.js failed (exit code $LASTEXITCODE)." }
