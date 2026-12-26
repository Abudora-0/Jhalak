// Drawn on a 24px grid, as in the Windows app
export const icons = {
  back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6L6 18',
  open: 'M3 7h6l2 2h10v10H3z',
  folder: 'M3 6h6l2 2h10v11H3z',
  file: 'M6 3h9l4 4v14H6zM14 3v5h5',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
  search: 'M11 18a7 7 0 1 0 0-14a7 7 0 0 0 0 14M16 16l5 5',
  wrap: 'M4 6h16M4 12h13a3 3 0 0 1 0 6h-4M15 15l-3 3 3 3M4 18h5',
  code: 'M9 8l-5 4 5 4M15 8l5 4-5 4',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6a3 3 0 0 0 0 6',
  rotate: 'M20 8a8 8 0 1 0 0 8M20 3v5h-5',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  chevron: 'M9 5l7 7-7 7',
} as const;

export type IconName = keyof typeof icons;
