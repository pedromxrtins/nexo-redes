[CmdletBinding(DefaultParameterSetName='Instalar')]
param(
    [Parameter(ParameterSetName='Instalar')][string]$Servidor,
    [Parameter(Mandatory,ParameterSetName='Verificar')][switch]$Verificar,
    [Parameter(Mandatory,ParameterSetName='Retomar')][switch]$Retomar
)
$ErrorActionPreference = 'Stop'
$origem = Join-Path $PSScriptRoot 'nexo-agent.exe'
$somas = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'SHA256SUMS') -Encoding UTF8
foreach ($linha in $somas) {
    if ($linha -notmatch '^([a-f0-9]{64})  ([A-Za-z0-9_.-]+)$') { throw 'Indice de integridade invalido.' }
    $arquivo = Join-Path $PSScriptRoot $Matches[2]
    $esperado = $Matches[1]
    if ((Get-FileHash -LiteralPath $arquivo -Algorithm SHA256).Hash -ne $esperado) {
        throw "Arquivo divergente. Baixe o pacote novamente. $arquivo"
    }
}
if (-not ($somas -match '  nexo-agent\.exe$')) { throw 'Falta o resumo do agente.' }
& $origem self-test
if ($LASTEXITCODE -ne 0) { throw 'Confira a plataforma e a arquitetura do pacote.' }
if ($Verificar) { return }

$atual = [Security.Principal.WindowsIdentity]::GetCurrent()
if (-not ([Security.Principal.WindowsPrincipal]$atual).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Use o PowerShell como administrador para instalar o servico.'
}
if (Get-CimInstance Win32_Service -Filter "Name='NexoAgent'") {
    throw 'O servico NexoAgent ja existe. Confira o portal e o servico antes de continuar.'
}
function Confirm-NexoFolder([string]$Raiz) {
    $dir = $Raiz
    foreach ($sub in @('TechPF','NexoAgent')) {
        $dir = Join-Path $dir $sub
        [void][IO.Directory]::CreateDirectory($dir)
        $item = Get-Item -LiteralPath $dir -Force
        if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $item.PSIsContainer) {
            throw 'Pasta de instalacao redirecionada. Confira as permissoes.'
        }
        $dono = (Get-Acl -LiteralPath $dir).GetOwner([Security.Principal.SecurityIdentifier]).Value
        if ($dono -notin @('S-1-5-18','S-1-5-32-544',$atual.User.Value)) { throw 'Proprietario da pasta inesperado.' }
    }
    return $dir
}
$destino = Confirm-NexoFolder $env:ProgramFiles
$dados = Confirm-NexoFolder $env:ProgramData
$estado = Join-Path $dados 'state'
$identidade = Join-Path $estado 'identity.bin'
$agente = Join-Path $destino 'nexo-agent.exe'
if (Test-Path -LiteralPath $agente) {
    if (((Get-Item -LiteralPath $agente -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        (Get-FileHash -LiteralPath $agente).Hash -ne (Get-FileHash -LiteralPath $origem).Hash) {
        throw 'Binario existente divergente. Nenhum arquivo foi substituido.'
    }
} else {
    [IO.File]::Copy($origem, $agente, $false)
}
if ($Retomar) {
    if (-not (Test-Path -LiteralPath $identidade)) { throw 'Nao existe uma identidade para retomar.' }
} else {
    if (Test-Path -LiteralPath $identidade) { throw 'Estado ja pareado. Se for a mesma instalacao, use -Retomar.' }
    if (-not $Servidor) { $Servidor = Read-Host 'Origem do portal (HTTPS)' }
    & $agente pair --server $Servidor
    if ($LASTEXITCODE -ne 0) { throw 'Pareamento interrompido. Verifique o codigo e o endereco.' }
}
& $agente check
if ($LASTEXITCODE -ne 0) { throw 'Confira o estado local antes de instalar o servico.' }
$opcoes = @{
    Name='NexoAgent'
    DisplayName='TechPF - Nexo Agent'
    PathName=('"'+$agente+'" supervise')
    StartMode='Automatic'
    StartName='NT AUTHORITY\LocalService'
    ServiceType=[byte]16
    ErrorControl=[byte]1
    DesktopInteract=$false
}
$r = Invoke-CimMethod -ClassName Win32_Service -MethodName Create -Arguments $opcoes
if ($r.ReturnValue -ne 0) { throw "Falha ao registrar servico $($r.ReturnValue). Identidade preservada. Use -Retomar." }
& "$env:SystemRoot\System32\sc.exe" failure NexoAgent reset= 86400 actions= restart/30000/restart/60000/restart/120000
if ($LASTEXITCODE -ne 0) { throw 'Servico registrado. Confira a politica de recuperacao antes de inicia-lo.' }
Start-Service -Name NexoAgent
Get-Service -Name NexoAgent
Write-Output 'Confira o primeiro sinal no portal. O estado fica em ProgramData\TechPF\NexoAgent\state.'
