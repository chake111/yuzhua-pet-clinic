import { execFileSync } from 'node:child_process'

export function validateStack({ project, base, apiBase, services }) {
  if (!/^yz-check-(?:[a-f0-9]{16}|\d+-\d+)$/.test(project)) throw Error('需要专用隔离项目，请运行 npm run check:isolated')
  const { web, db, backend } = services
  const ports = web.ports['8080/tcp']
  if (ports?.length !== 1 || ports[0].HostIp !== '127.0.0.1' ||
      base !== 'http://127.0.0.1:' + ports[0].HostPort || apiBase !== base + '/api') throw Error('拒绝写入未知服务地址')
  for (const [service, target, suffix] of [[db, '/var/lib/mysql', 'mysql'], [backend, '/app/uploads', 'uploads']]) {
    const mounts = service.mounts.filter(m => m.Destination === target)
    if (mounts.length !== 1 || mounts[0].Type !== 'volume' || mounts[0].Name !== project + '-' + suffix) throw Error('数据卷与隔离项目不匹配')
  }
}

export function verifyStack(base, apiBase, project = process.env.COMPOSE_PROJECT_NAME) {
  if (!project || !project.startsWith('yz-check-')) throw Error('请使用 npm run check:isolated 创建隔离服务')
  const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim()
  const services = {}
  for (const name of ['web', 'backend', 'db']) {
    const id = docker('ps', '-q', '--filter', 'label=com.docker.compose.project=' + project,
      '--filter', 'label=com.docker.compose.service=' + name)
    if (!/^[0-9a-f]+$/.test(id)) throw Error('缺少唯一运行实例 ' + name)
    const inspect = key => JSON.parse(docker('inspect', '--format', '{{json .' + key + '}}', id))
    services[name] = { ports: inspect('NetworkSettings.Ports'), mounts: inspect('Mounts') }
  }
  validateStack({ project, base, apiBase, services })
  for (const suffix of ['mysql', 'uploads']) {
    const owner = docker('volume', 'inspect', '--format', '{{index .Labels "com.docker.compose.project"}}', project + '-' + suffix)
    if (owner !== project) throw Error('卷归属校验失败')
  }
}
