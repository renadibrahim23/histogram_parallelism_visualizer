// Source region of the low-light input in the team's our485 report figures.
// The other two panels are the historical result and a normal-light reference.
export const lowPanel = { x: 17, y: 73, width: 528, height: 352, fullWidth: 1650, fullHeight: 462 }
export const scenes = [
  { id: 17, title: 'Writing desk' },
  { id: 105, title: 'Under the sink' },
  { id: 450, title: 'Still life' },
  { id: 515, title: 'Backpack' },
  { id: 643, title: 'Shoes' },
]
export const lolSamples = scenes.map(({ id, title }) => ({
  id,
  title,
  name: 'lol-' + id,
  path: 'report/figures/our485_' + id + '_montage.png',
}))
