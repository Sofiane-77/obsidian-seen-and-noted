import { getLanguage } from 'obsidian';
import { toBritish } from './british';

// A colon or a question mark never starts a line in French
const keepTogether = (text: string) => text.replace(/ (?=[:;?!%»])/g, '\u00a0').replace(/« /g, '«\u00a0');

// The texts of one owner, in English and in French.
// defaults: the values its texts can name without the caller giving them.
export function createTexts<K extends string>({ en, fr }: { en: Record<K, string>; fr: Record<K, string> }, defaults: Record<string, () => string | number> = {}) {
	// Only made when Obsidian is in "English (GB)"
	let british: Record<K, string> | undefined;

	function textOf(key: K): string {
		const language = getLanguage();
		if (language === 'fr') return keepTogether(fr[key]);
		if (language !== 'en-GB') return en[key];
		british ??= Object.fromEntries(Object.entries<string>(en).map(([name, text]) => [name, toBritish(text)])) as Record<K, string>;
		return british[key];
	}

	function t(key: K, values: Record<string, string | number> = {}): string {
		const rules = new Intl.PluralRules(getLanguage() === 'fr' ? 'fr' : 'en');
		return textOf(key)
			// {count:title|titles}
			.replace(/{(\w+):([^|}]*)\|([^}]*)}/g, (_, name: string, one: string, many: string) => rules.select(Number(values[name])) === 'one' ? one : many)
			.replace(/{(\w+)}/g, (placeholder, name: string) => String(values[name] ?? (Object.prototype.hasOwnProperty.call(defaults, name) ? defaults[name]?.() : placeholder)));
	}

	// The same words in each language, the one of the user first
	const inEveryLanguage = (key: K): string[] => Array.from(new Set([t(key), en[key], fr[key]]));

	return { t, inEveryLanguage };
}
