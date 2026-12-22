#!/bin/sh
set -eu
cd -- "$(dirname -- "$0")"
[ "$(id -u)" = 0 ] || { echo 'Use sudo para remover o serviço.' >&2; exit 1; }
unit=/etc/systemd/system/nexo-agent.service
bin=/usr/local/bin/nexo-agent
if [ -L "$unit" ] || [ -L "$bin" ] || ! cmp -s nexo-agent.service "$unit" || ! cmp -s nexo-agent "$bin"; then
    echo 'A instalação difere deste pacote. Confira o serviço e o binário antes de remover.' >&2
    exit 1
fi
printf 'Parar e remover o serviço Nexo Agent desta máquina? [s/N] '
IFS= read -r decision
case "$decision" in s|S) ;; *) exit 0 ;; esac
systemctl disable --now nexo-agent.service
rm -- "$unit" "$bin"
systemctl daemon-reload
echo 'Serviço removido. Revogue a instalação no portal. Usuário e estado privado preservados.'
