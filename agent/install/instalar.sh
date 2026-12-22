#!/bin/sh
set -eu
cd -- "$(dirname -- "$0")"
sha256sum --strict --check SHA256SUMS
grep -Eq '^[a-f0-9]{64}  nexo-agent$' SHA256SUMS
./nexo-agent self-test
if [ "${1:-}" = '--verificar' ]; then exit 0; fi
[ "$(id -u)" = 0 ] || { echo 'Use sudo para instalar o serviço.' >&2; exit 1; }
command -v runuser >/dev/null
command -v systemctl >/dev/null
[ -d /run/systemd/system ] || { echo 'Este instalador exige systemd.' >&2; exit 1; }
unit=/etc/systemd/system/nexo-agent.service
bin=/usr/local/bin/nexo-agent
state=/var/lib/nexo-agent
user=nexo-agent
if [ -e "$unit" ] || [ -L "$unit" ] || systemctl cat nexo-agent.service >/dev/null 2>&1; then
    echo 'Serviço existente. Confira a instalação antes de prosseguir.' >&2
    exit 1
fi
if ! id "$user" >/dev/null 2>&1; then
    useradd --system --user-group --home-dir "$state" --no-create-home --shell "$(command -v nologin)" "$user"
fi
[ "$(id -u "$user")" != 0 ] && [ "$(id -gn "$user")" = "$user" ] && [ "$(getent passwd "$user" | cut -d: -f6)" = "$state" ] &&
    [ "$(basename "$(getent passwd "$user" | cut -d: -f7)")" = nologin ] || { echo 'Conta de serviço incompatível.' >&2; exit 1; }
if [ -L "$state" ] || { [ -e "$state" ] && [ "$(stat -c '%U:%G:%a' "$state")" != "$user:$user:700" ]; }; then
    echo 'A pasta de estado existente não é exclusiva do agente.' >&2
    exit 1
fi
install -d -m 0700 -o "$user" -g "$user" "$state"
if [ -L "$bin" ] || { [ -e "$bin" ] && ! cmp -s nexo-agent "$bin"; }; then
    echo 'Binário existente divergente. Nenhum arquivo foi substituído.' >&2
    exit 1
fi
if [ ! -e "$bin" ]; then install -o root -g root -m 0755 nexo-agent "$bin"; fi
if [ "${1:-}" != '--retomar' ]; then
    [ ! -e "$state/identity.bin" ] || { echo 'Já pareado. Para a mesma instalação use --retomar.' >&2; exit 1; }
    portal="${1:-}"
    if [ -z "$portal" ]; then printf 'Origem HTTPS do portal: '; IFS= read -r portal; fi
    runuser -u "$user" -- "$bin" pair --server "$portal"
fi
runuser -u "$user" -- "$bin" check
install -m 0644 -o root -g root nexo-agent.service "$unit"
systemctl daemon-reload
systemctl enable --now nexo-agent.service
systemctl is-active nexo-agent.service
echo 'Verifique o primeiro sinal no portal. Estado privado em /var/lib/nexo-agent.'
