import type { Palette } from '../../../core/theme/theme';

// The looks of the pictures to share. The first of each is the usual one.
export const PICTURE_STYLES = ['simple', 'light', 'cinema', 'paper', 'journal', 'film', 'gala', 'neon', 'pastel'] as const;
export type PictureStyle = typeof PICTURE_STYLES[number];

export const PICTURE_LAYOUTS = {
	recap: ['full', 'detailed', 'posters', 'podium', 'wall', 'numbers'],
	grid: ['grid', 'titles', 'ranked', 'first', 'mosaic'],
	tierList: ['grid', 'titles', 'small', 'text'],
} as const;
export type PictureKind = keyof typeof PICTURE_LAYOUTS;
export type PictureLayout<K extends PictureKind = PictureKind> = typeof PICTURE_LAYOUTS[K][number];

// As high as needed, for a post, for a story
export const PICTURE_FORMATS = ['auto', 'square', 'story'] as const;
export type PictureFormat = typeof PICTURE_FORMATS[number];
export const FORMAT_HEIGHTS: Record<PictureFormat, number | null> = { auto: null, square: 1080, story: 1920 };

export interface Look<K extends PictureKind = PictureKind> { style: PictureStyle; layout: PictureLayout<K>; format: PictureFormat }
// The choices of the user
export type PictureChoices = Partial<Record<PictureKind | 'style' | 'format', string>>;

// Too long to be read in a square
export const hasFormat = (layout: PictureLayout, format: PictureFormat) => layout !== 'detailed' || format !== 'square';

// Settings can be edited by hand
export function lookOf<K extends PictureKind>(kind: K, choices: PictureChoices): Look<K> {
	const layouts = PICTURE_LAYOUTS[kind] as readonly [PictureLayout<K>, ...PictureLayout<K>[]];
	const layout = layouts.find(name => name === choices[kind]) ?? layouts[0];
	const format = PICTURE_FORMATS.find(name => name === choices.format) ?? 'auto';
	return {
		style: PICTURE_STYLES.find(name => name === choices.style) ?? 'simple',
		layout,
		format: hasFormat(layout, format) ? format : 'auto',
	};
}

export interface StyleLook {
	colors: Palette;
	// The background goes from its colour to this one
	end?: string;
	isSerif?: boolean;
	// Room for what is drawn around the picture
	inset?: [x: number, y: number];
}

// The pictures leave Obsidian: they have their own colours. Only "simple" follows the theme of Seen & Noted.
export const STYLE_LOOKS: Record<PictureStyle, StyleLook> = {
	simple: { colors: { background: '#15161d', cards: '#23252f', text: '#f4f2ec', muted: '#a9abb8', accent: '#e9b44c', stars: '#e9b44c', charts: '#e9b44c' } },
	light: { colors: { background: '#ffffff', cards: '#ececf0', text: '#16161a', muted: '#5f6068', accent: '#2b59c3', stars: '#a86200', charts: '#2b59c3' } },
	cinema: { colors: { background: '#111116', cards: '#34343c', text: '#ffffff', muted: '#d3d4dc', accent: '#ffcc55', stars: '#ffcc55', charts: '#ffcc55' } },
	paper: { colors: { background: '#f3ecdd', cards: '#e2d7c1', text: '#2a2420', muted: '#665a4d', accent: '#a3301e', stars: '#a3301e', charts: '#a3301e' }, isSerif: true },
	journal: { colors: { background: '#f5f4ef', cards: '#dcdad2', text: '#111111', muted: '#55534d', accent: '#111111', stars: '#111111', charts: '#333333' }, isSerif: true, inset: [24, 40] },
	film: { colors: { background: '#161311', cards: '#2b2622', text: '#fbf1dc', muted: '#b9ab93', accent: '#ff9d2e', stars: '#ff9d2e', charts: '#ff9d2e' }, inset: [0, 78] },
	gala: { colors: { background: '#3a0f1b', cards: '#551f2e', text: '#fbf0d9', muted: '#d6b8a8', accent: '#e6c068', stars: '#e6c068', charts: '#e6c068' }, end: '#1a060c', isSerif: true, inset: [44, 44] },
	neon: { colors: { background: '#120a2a', cards: '#2c1a55', text: '#f5efff', muted: '#bdaee2', accent: '#ff5cc8', stars: '#4de3ff', charts: '#4de3ff' }, end: '#33104f' },
	pastel: { colors: { background: '#fde4ec', cards: '#f7f3ff', text: '#3b2f4f', muted: '#65557b', accent: '#a82a73', stars: '#a82a73', charts: '#7a55c7' }, end: '#dfe5ff' },
};

const WALLS: readonly (readonly [columns: number, rows: number])[] = [[1, 1], [2, 1], [3, 1], [2, 2], [3, 2], [4, 2], [3, 3], [4, 3], [5, 3], [4, 4], [5, 4], [6, 4]];
// How many posters on each row of the wall. Nobody is left out: the rows are even, give or take one, and the longest come first.
export function wallRows(count: number): number[] {
	const shown = Math.min(Math.max(count, 1), 24);
	const [, rows] = WALLS.find(([columns, rows]) => columns * rows >= shown) ?? [6, 4];
	return Array.from({ length: rows }, (_, i) => Math.floor(shown / rows) + (i < shown % rows ? 1 : 0));
}

// The blocks of a long picture, cut into the pages of a story: as few as possible, then as even as possible
export function storyPages(heights: readonly number[], first: number, room: number, gap: number): number[][] {
	const fill = (limit: number) => {
		const pages: number[][] = [[]];
		let used = 0;
		heights.forEach((height, i) => {
			const page = pages[pages.length - 1] ?? [];
			const most = Math.min(limit, pages.length === 1 ? first : room);
			if (page.length > 0 && used + gap + height > most || page.length === 0 && pages.length === 1 && height > first) {
				pages.push([i]);
				used = height;
			} else {
				used += (page.length > 0 ? gap : 0) + height;
				page.push(i);
			}
		});
		return pages;
	};
	const least = fill(Infinity);
	for (let limit = Math.max(0, ...heights); limit < room; limit += 20) {
		const pages = fill(limit);
		if (pages.length === least.length) return pages;
	}
	return least;
}

// Titles one after the other, on as many lines as needed
export function flow(titles: readonly string[], width: number, measure: (text: string) => number): string[] {
	const lines: string[] = [];
	for (const title of titles) {
		const last = lines[lines.length - 1];
		const longer = `${last} · ${title}`;
		if (last !== undefined && measure(longer) <= width) lines[lines.length - 1] = longer;
		else lines.push(title);
	}
	return lines;
}
