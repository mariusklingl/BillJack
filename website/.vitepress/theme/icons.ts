// Own line icons for the website (24 × 24 grid, stroke only, inherit the text colour).
export const ICONS = {
  invoice: 'M7 3h7l4 4v14H7z M14 3v4h4 M10 11h5 M10 14h5 M10 17h3',
  repeat: 'M5 12a7 7 0 0 1 12-5l2 2 M19 4v5h-5 M19 12a7 7 0 0 1-12 5l-2-2 M5 20v-5h5',
  undo: 'M9 7 5 11l4 4 M5 11h9a5 5 0 0 1 0 10h-3',
  quote: 'M6 3h9l3 3v15H6z M9 9h6 M9 12h6 M9 16l2 2 4-4',
  bell: 'M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15z M10 21h4',
  code: 'M7 3h7l4 4v14H7z M14 3v4h4 M11 12l-2 2.5 2 2.5 M14 12l2 2.5-2 2.5',
  receipt: 'M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21z M9 8h6 M9 11h6 M9 14h4',
  bank: 'M3 9l9-5 9 5 M5 9v8 M9.5 9v8 M14.5 9v8 M19 9v8 M3 20h18',
  match: 'M4.5 12a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0-9 0 M10.5 12a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0-9 0',
  chart: 'M4 20h16 M7 16v-5 M11 16V7 M15 16v-7 M19 16v-3',
  box: 'M12 3l8 4v10l-8 4-8-4V7z M4 7l8 4 8-4 M12 11v10',
  mail: 'M4 6h16v12H4z M4 7l8 6 8-6',
  sparkle:
    'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  plug: 'M9 3v5 M15 3v5 M6 8h12v3a6 6 0 0 1-12 0z M12 17v4',
  shield: 'M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z M9 12l2 2 4-4',
  lock: 'M6 11h12v10H6z M8.5 11V8a3.5 3.5 0 0 1 7 0v3 M12 15v2',
  server: 'M4 4h16v6H4z M4 14h16v6H4z M8 7h.01 M8 17h.01',
  download: 'M12 4v11 M7 10l5 5 5-5 M5 20h14',
  key: 'M4 16a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0 M10 13.5 20 3.5 M17 6.5l2 2 M14 9.5l2 2',
  history: 'M4 12a8 8 0 1 0 2.3-5.6L4 8.7 M4 4v4.7h4.7 M12 8v4l3 2',
  keyboard: 'M3 7h18v10H3z M7 10h.01 M11 10h.01 M15 10h.01 M7 14h10',
  star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z',
  users:
    'M5.5 8a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0 M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6 M16 4.5a3.5 3.5 0 0 1 0 6.5 M18 14c2 .6 3 2.6 3 6',
  eyeOff:
    'M3 3l18 18 M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 8.5 4 9.5 6a12.7 12.7 0 0 1-2.8 3.6 M6.3 7.6C4.5 8.9 3.2 10.6 2.5 12c1 2 4.5 6 9.5 6 1.6 0 3-.4 4.3-1 M9.9 10a3 3 0 0 0 4.1 4.1',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  minus: 'M6 12h12',
  arrowRight: 'M5 12h14 M13 6l6 6-6 6',
  inbox: 'M4 13l2.5-8h11L20 13v6H4z M4 13h5l1 2h4l1-2h5',
} as const;

export type IconName = keyof typeof ICONS;
