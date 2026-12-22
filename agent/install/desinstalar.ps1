#Requires -RunAsAdministrator
[CmdletBinding(SupportsShouldProcess,ConfirmImpact='High')]
param()
$ErrorActionPreference = 'Stop'
$arquivo = Join-Path $env:ProgramFiles 'TechPF\NexoAgent\nexo-agent.exe'
$servico = Get-CimInstance Win32_Service -Filter "Name='NexoAgent'"
if (-not $servico) { throw 'Servico NexoAgent ausente.' }
if ($servico.PathName -ne ('"'+$arquivo+'" supervise')) { throw 'Caminho inesperado. Nenhum servico alterado.' }
if ($PSCmdlet.ShouldProcess('NexoAgent','Parar e remover o servico local, preservando o estado privado')) {
    Stop-Service -Name NexoAgent
    $r = Invoke-CimMethod -InputObject $servico -MethodName Delete
    if ($r.ReturnValue -ne 0) { throw 'Nao foi possivel remover o registro do servico.' }
    if (Test-Path -LiteralPath $arquivo -PathType Leaf) {
        $item = Get-Item -LiteralPath $arquivo -Force
        foreach ($p in @($item,$item.Directory,$item.Directory.Parent)) {
            if ($p.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Arquivo preservado. Caminho redirecionado.' }
        }
        Remove-Item -LiteralPath $arquivo
    }
    Write-Output 'Servico removido. Revogue a instalacao no portal. O estado privado foi preservado.'
}
