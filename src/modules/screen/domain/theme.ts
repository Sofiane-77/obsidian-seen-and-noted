export const COLORS = ['background', 'cards', 'text', 'muted', 'accent', 'stars', 'charts'] as const;
export type ColorName = typeof COLORS[number];
export type Palette = Record<ColorName, string>;
export const VARIANTS = ['light', 'dark'] as const;
export type Variant = typeof VARIANTS[number];

export interface Theme {
	name: { en: string; fr?: string };
	author: string;
	light: Palette;
	dark: Palette;
}

const HEX = /^#[0-9a-f]{6}$/i;

function luminance(color: string): number {
	const [red = 0, green = 0, blue = 0] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

// From 1 to 21, as in WCAG
export function contrast(a: string, b: string): number {
	const [low = 0, high = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
	return (high + 0.05) / (low + 0.05);
}

// Black or white, the one that can be read on this colour
export const textOn = (color: string) => contrast(color, '#000000') >= contrast(color, '#ffffff') ? '#000000' : '#ffffff';

const NEEDED: [ColorName, number][] = [['text', 7], ['muted', 4.5], ['accent', 4.5], ['stars', 3], ['charts', 3]];

export interface ContrastProblem { variant: Variant; color: ColorName; on: ColorName; ratio: number; needed: number }

export function hardToRead(theme: Pick<Theme, Variant>): ContrastProblem[] {
	return VARIANTS.flatMap(variant => NEEDED.flatMap(([color, needed]) => (['background', 'cards'] as const).flatMap(on => {
		// Never says 4.5 when it is 4.49
		const ratio = Math.floor(contrast(theme[variant][color], theme[variant][on]) * 100) / 100;
		return ratio < needed ? [{ variant, color, on, ratio, needed }] : [];
	})));
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

// What is missing or wrong in a file, in words for the person who wrote it
export function themeProblems(value: unknown): string[] {
	if (!isObject(value)) return ['a theme is an object'];
	const problems = Object.keys(value).filter(key => !['name', 'author', ...VARIANTS].includes(key)).map(key => `"${key}" is not known`);
	if (!isObject(value['name']) || typeof value['name']['en'] !== 'string' || !value['name']['en'].trim()) problems.push('"name" needs "en"');
	if (typeof value['author'] !== 'string' || !value['author'].trim()) problems.push('"author" is missing');
	for (const variant of VARIANTS) {
		const palette = value[variant];
		if (!isObject(palette)) problems.push(`"${variant}" is missing`);
		else {
			for (const color of COLORS) if (typeof palette[color] !== 'string' || !HEX.test(palette[color])) problems.push(`${variant}.${color} must look like #1a2b3c`);
			for (const key of Object.keys(palette)) if (!(COLORS as readonly string[]).includes(key)) problems.push(`${variant}.${key} is not known`);
		}
	}
	if (problems.length > 0) return problems;
	return hardToRead(value as unknown as Theme).map(({ variant, color, on, ratio, needed }) => `${variant}: "${color}" on "${on}" has a contrast of ${ratio}, it needs ${needed}`);
}

// Settings can be edited by hand or come from an older version
export function isTheme(value: unknown): value is Theme {
	return isObject(value) && isObject(value['name']) && VARIANTS.every(variant => {
		const palette = value[variant];
		return isObject(palette) && COLORS.every(color => typeof palette[color] === 'string' && HEX.test(palette[color]));
	});
}

export function writeTheme(theme: Theme): string {
	const palette = (variant: Variant) => Object.fromEntries(COLORS.map(color => [color, theme[variant][color].toLowerCase()]));
	return `${JSON.stringify({ name: theme.name, author: theme.author, light: palette('light'), dark: palette('dark') }, null, '\t')}\n`;
}

// Both variants at once: the switch from light to dark needs no code
export function themeVariables(theme: Theme): Record<string, string> {
	const variables: Record<string, string> = {};
	for (const variant of VARIANTS) {
		for (const color of COLORS) variables[`--seen-and-noted-${variant}-${color}`] = theme[variant][color];
		variables[`--seen-and-noted-${variant}-on-accent`] = textOn(theme[variant].accent);
	}
	return variables;
}
