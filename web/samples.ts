import moon from '../Data/Input/moon.png'
import { samples as publishable } from './publicSamples'
import { lolSamples, lowPanel } from '../shared/lol'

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
  { name: 'moon.png', url: moon, record: () => import('./records/moon.json') },
  ...publishable,
  ...lolSamples.map(({ id, title, name, path }) => ({
    name: name + '.png',
    url: figures['../' + path],
    record: recordings['./records/' + name + '.json'],
    lol: { id, title, panel: lowPanel },
  })),
]
