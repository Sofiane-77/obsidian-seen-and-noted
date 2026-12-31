// Shown on the sheet only for who asks for them: they start turned off, for everyone
export const SHEET_EXTRAS = ['timesSeen', 'imdbVotes', 'addedDay', 'shortcutsEverywhere'] as const;
export type SheetExtra = typeof SHEET_EXTRAS[number];
export const cleanExtras = (saved: unknown): SheetExtra[] => SHEET_EXTRAS.filter(name => Array.isArray(saved) && saved.includes(name));
