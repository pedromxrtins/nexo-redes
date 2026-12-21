// Heurística conservadora. Não substitui a revisão humana de comentários e scripts.
export function containsSecret(text: string) {
  return /(?:^|[\s;,{])(?:[\w-]*password|passphrase|secret|shared-secret|private-key|preshared-key|pre-shared-key|authentication-key|encryption-key|auth-key|radius-secret|wpa2?-pre-shared-key|community|token|snmp-community|api-key|key)\s*=\s*(?!"\s*"(?:\s|$))\S|-----BEGIN [\w ]*PRIVATE KEY|(?:https?|ftp):\/\/[^\s/]+:[^\s/]+@|show-sensitive|\/(?:system\s+)?script\s+(?:add|set)|\b(?:source|on-event|on-up|on-down)\s*=/im.test(
    text.replace(/\\\s*\r?\n\s*/g, ''),
  )
}
