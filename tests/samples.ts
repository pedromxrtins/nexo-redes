import { models, modes, type Config } from '../shared/configurator.ts'
export const sampleLink = (i: number): Config['links'][number] => ({
  port: 'ether' + (i + 1),
  type: 'Estático',
  address: `10.${20 + i}.0.2`,
  prefix: 24,
  gateway: `10.${20 + i}.0.1`,
})
export const exampleConfig: Config = {
  model: models[0],
  os: '7.18.2',
  lan: 'ether5',
  address: '192.168.40.1',
  prefix: 24,
  mode: modes[0],
  services: ['WinBox', 'ICMP'],
  links: [sampleLink(0), sampleLink(1)],
}

export const sampleExport = `# Exemplo fictício para revisão local
/ip address
add address=192.0.2.1/24 interface=ether3
/ip route
add gateway=198.51.100.1 distance=1 dst-address=0.0.0.0/0
/ip firewall filter
add chain=input action=accept connection-state=established,related
add chain=input action=drop
add chain=forward action=accept connection-state=established,related
add chain=forward action=drop`
