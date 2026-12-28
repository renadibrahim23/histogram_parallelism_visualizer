import camera from '../Data/Input/camera.png'
import clock from '../Data/Input/clock_motion.png'

export const samples = [
  { name: 'camera.png', url: camera, record: () => import('./records/camera.json') },
  { name: 'clock_motion.png', url: clock, record: () => import('./records/clock_motion.json') },
]
