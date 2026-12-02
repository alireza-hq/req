$ErrorActionPreference = 'Stop'
$argsForTauri = @('exec', 'tauri', 'build', '--ci')
$certificate = $null
$pfx = $null
$settings = $null
try {
  if ($env:REQ_WINDOWS_PFX) {
    if (!$env:REQ_WINDOWS_PFX_PASSWORD) { throw 'The Windows signing password is missing.' }
    $pfx = Join-Path $env:RUNNER_TEMP 'req-signing.pfx'
    $settings = Join-Path $env:RUNNER_TEMP 'req-signing.json'
    [IO.File]::WriteAllBytes($pfx, [Convert]::FromBase64String($env:REQ_WINDOWS_PFX))
    $password = ConvertTo-SecureString $env:REQ_WINDOWS_PFX_PASSWORD -AsPlainText -Force
    $certificate = Import-PfxCertificate -FilePath $pfx -CertStoreLocation Cert:\CurrentUser\My -Password $password |
      Where-Object HasPrivateKey | Select-Object -First 1
    if (!$certificate) { throw 'The Windows signing certificate has no private key.' }
    $config = @{
      bundle = @{ windows = @{
        certificateThumbprint = $certificate.Thumbprint
        digestAlgorithm = 'sha256'
        timestampUrl = 'http://timestamp.digicert.com'
        tsp = $true
      } }
    }
    $config | ConvertTo-Json -Depth 4 -Compress | Set-Content -LiteralPath $settings -Encoding utf8
    $argsForTauri += @('--config', $settings)
  }
  $argsForTauri += @('--', '--locked')
  pnpm @argsForTauri
  if ($LASTEXITCODE -ne 0) { throw 'Tauri packaging failed.' }
} finally {
  if ($certificate) { Remove-Item -LiteralPath "Cert:\CurrentUser\My\$($certificate.Thumbprint)" -ErrorAction SilentlyContinue }
  if ($pfx) { Remove-Item -LiteralPath $pfx -ErrorAction SilentlyContinue }
  if ($settings) { Remove-Item -LiteralPath $settings -ErrorAction SilentlyContinue }
}
