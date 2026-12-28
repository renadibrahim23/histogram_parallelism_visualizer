import { spawnSync } from 'node:child_process'
function run(bin: string, args: string[]) {
  const r = spawnSync(bin, args, { stdio: 'inherit', windowsHide: true })
  if (r.error) throw r.error
  if (r.status !== 0) process.exit(r.status ?? 1)
}
if (process.platform === 'win32') run('cmd.exe', ['/d', '/c', 'server\\windows-build.cmd'])
else {
  run('cmake', ['-S', '.', '-B', 'build/release', '-DCMAKE_BUILD_TYPE=Release'])
  run('cmake', ['--build', 'build/release', '--parallel', '4'])
  run('ctest', ['--test-dir', 'build/release', '--output-on-failure'])
}
