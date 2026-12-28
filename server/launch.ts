import { spawn } from 'node:child_process'
import { limits } from '../shared/cloud.ts'

// A closed command set. No original filename, HTTP data, environment override or shell expression.
export function cloudCommand(
  executable: string,
  args: string[],
  mpiRanks: number,
  linux = process.platform === 'linux',
) {
  if (!mpiRanks) return { command: executable, args }
  const options = linux
    ? ['--host', 'localhost:2', '--oversubscribe', '--bind-to', 'none', '--timeout', '9']
    : []
  return {
    command: linux ? '/usr/bin/mpiexec' : 'mpiexec.exe',
    args: [...options, '-n', String(mpiRanks), executable, ...args],
  }
}

export async function runChild(
  executable: string,
  args: string[],
  mpiRanks: number,
  cwd: string,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
  const win = process.platform === 'win32'
  const invocation = cloudCommand(executable, args, mpiRanks)
  const stop = AbortSignal.timeout(limits.childMs)
  const deadline = signal ? AbortSignal.any([signal, stop]) : stop
  return new Promise<void>((resolve, reject) => {
    const child = spawn(invocation.command, invocation.args, {
      cwd,
      windowsHide: true,
      detached: !win,
      shell: false,
      stdio: 'ignore',
      env: win
        ? {
            SystemRoot: process.env.SystemRoot,
            PATH: process.env.PATH,
            TEMP: cwd,
            TMP: cwd,
            MSMPI_BIN: process.env.MSMPI_BIN,
          }
        : {
            PATH: '/usr/bin:/bin',
            HOME: cwd,
            TMPDIR: cwd,
            OMP_DYNAMIC: 'FALSE',
            OMP_THREAD_LIMIT: String(limits.maxWorkers),
            OMP_WAIT_POLICY: 'PASSIVE',
            OMP_STACKSIZE: '1M',
            OPENBLAS_NUM_THREADS: '1',
          },
    })
    let force: NodeJS.Timeout | undefined
    function terminate() {
      if (!child.pid) return
      if (win) {
        // Windows is a loopback test host. The hosted container always uses Linux.
        if (!mpiRanks) {
          child.kill()
          return
        }
        const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
          stdio: 'ignore',
          windowsHide: true,
        })
        killer.on('error', () => child.kill())
        force = setTimeout(() => child.kill(), 750)
        return
      }
      // Allow mpiexec to stop its ranks first. Bound the entire subprocess group.
      child.kill('SIGTERM')
      const group = -child.pid
      force = setTimeout(() => {
        try {
          process.kill(group, 'SIGKILL')
        } catch {
          /* already exited */
        }
      }, 750)
    }
    deadline.addEventListener('abort', terminate, { once: true })
    child.once('error', reject)
    child.once('close', (code) => {
      deadline.removeEventListener('abort', terminate)
      if (force) {
        clearTimeout(force)
        if (!win && child.pid)
          try {
            process.kill(-child.pid, 'SIGKILL')
          } catch {
            /* group is gone */
          }
      }
      if (deadline.aborted) reject(deadline.reason)
      else if (code !== 0) reject(new Error('Native execution failed'))
      else resolve()
    })
  })
}
