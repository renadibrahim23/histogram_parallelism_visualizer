import camera from '../Data/Input/camera.png'
import clock from '../Data/Input/clock_motion.png'
import { lolSamples, lowPanel } from '../shared/lol'

// Import URLs only. The gallery loads the figures on demand, and selecting
// a scene loads its recording for verification against the decoded pixels.
const figures = import.meta.glob<string>('../report/figures/our485_*_montage.png', {
  query: '?url',
  import: 'default',
  eager: true,
})
const recordings = import.meta.glob('./records/lol-*.json')
export interface Sample {
  name: string
  url: string
  record: () => Promise<unknown>
  lol?: { id: number; title: string; panel: typeof lowPanel }
}

export const samples: Sample[] = [
  { name: 'camera.png', url: camera, record: () => import('./records/camera.json') },
  { name: 'clock_motion.png', url: clock, record: () => import('./records/clock_motion.json') },
  ...lolSamples.map(({ id, title, name, path }) => ({
    name: name + '.png',
    url: figures['../' + path],
    record: recordings['./records/' + name + '.json'],
    lol: { id, title, panel: lowPanel },
  })),
]
