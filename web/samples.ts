import moon from '../Data/Input/moon.png'
import { samples as publishable, type Sample } from './publicSamples'

export type { Sample } from './publicSamples'

export const samples: Sample[] = [
  { name: 'moon.png', url: moon, record: () => import('./records/moon.json') },
  ...publishable,
]
