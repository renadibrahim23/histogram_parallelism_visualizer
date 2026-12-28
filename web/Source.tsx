import { useEffect, useRef, useState } from 'react'
import seq from '../sequential/src/histeq_common.cpp?raw'
import omp from '../omp/kernel.hpp?raw'
import mpi from '../mpi/kernel.hpp?raw'
import runner from '../native/runner.cpp?raw'
import { type Kind } from '../shared/data'
const code = { seq, omp, mpi, runner }
const files = {
  seq: 'sequential/src/histeq_common.cpp',
  omp: 'omp/kernel.hpp',
  mpi: 'mpi/kernel.hpp',
  runner: 'native/runner.cpp',
}
const anchors: Record<string, string> = {
  lutWait: '#pragma omp for schedule(static)',
  init: 'void histogram',
  fork: '#pragma omp parallel',
  count: 'local_bins[image[i]]',
  wait: '#pragma omp critical',
  merge: 'bins[i] +=',
  unlock: '"unlock"',
  barrier: '#pragma omp barrier',
  prefix: 'running_count +=',
  totals: '"totals"',
  offset: 'offset +=',
  normalize: '255LL',
  remap: 'output[i] = mapping',
  join: '"done"',
  scatter: 'MPI_Scatterv',
  reduce: 'MPI_Allreduce',
  exscan: 'MPI_Exscan',
  allgather: 'MPI_Allgatherv',
  gather: 'MPI_Gatherv',
  done: '"done"',
}
export function Source({ kind, state }: { kind: Kind; state: string }) {
  const [file, pick] = useState<keyof typeof files>(kind)
  const [follow, set] = useState(true)
  useEffect(() => pick(kind), [kind])
  const target = useRef<HTMLDivElement>(null)
  const lines = code[file].split('\n')
  const needle =
    file === 'seq'
      ? ((
          {
            ready: 'return hist',
            count: '++hist',
            prefix: 'cum +=',
            normalize: 'max_level_u) / n',
            remap: 'out[i] =',
            done: 'out[i] =',
          } as Record<string, string>
        )[state] ?? 'build_histogram')
      : file === 'mpi'
        ? ((
            {
              init: 'MPI_Comm_rank',
              count: 'localBins[local[i]]',
              prefix: 'running += bins',
              remap: 'local[i] = mapping',
            } as Record<string, string>
          )[state] ?? anchors[state])
        : anchors[state]
  const line =
    file === kind && state
      ? lines.findIndex((l) => (state === 'lutWait' ? l.trim() === needle : l.includes(needle)))
      : -1
  useEffect(() => {
    if (follow) target.current?.scrollIntoView({ block: 'center' })
  }, [line, file, follow])
  return (
    <section className="source">
      <div className="panelbar">
        <select
          aria-label="Source file"
          value={file}
          onChange={(e) => pick(e.target.value as keyof typeof files)}
        >
          {Object.entries(files).map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </select>
        <div className="grow" />
        <label>
          <input type="checkbox" checked={follow} onChange={() => set(!follow)} />
          Follow execution
        </label>
      </div>
      <div className="code">
        {lines.map((l, i) => (
          <div key={i} ref={i === line ? target : undefined} className={i === line ? 'current' : ''}>
            <span>{i + 1}</span>
            {l
              .split(
                /(\/\/.*|".*?"|#\w+|\b(?:auto|int|unsigned|void|char|return|if|for|static|const|using|bool|include|double|size_t|uint64_t|uint8_t|vector|constexpr|namespace)\b|\b(?:MPI_|omp_|IP_)\w+|\b\d+\b)/g,
              )
              .map((s, j) =>
                j % 2 ? (
                  <b
                    key={j}
                    className={
                      s.startsWith('//')
                        ? 'comment'
                        : /^([0-9"])/.test(s)
                          ? 'number'
                          : s.includes('_')
                            ? 'call'
                            : ''
                    }
                  >
                    {s}
                  </b>
                ) : (
                  s
                ),
              )}
          </div>
        ))}
      </div>
    </section>
  )
}
