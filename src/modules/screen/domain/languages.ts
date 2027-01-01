// What TMDB translates, the languages with enough titles
export const LANGUAGES = [
	'ar-SA', 'bg-BG', 'ca-ES', 'cs-CZ', 'da-DK', 'de-DE', 'el-GR', 'en-GB', 'en-US', 'es-ES', 'es-MX', 'et-EE', 'eu-ES', 'fa-IR', 'fi-FI', 'fr-CA', 'fr-FR',
	'gl-ES', 'he-IL', 'hi-IN', 'hr-HR', 'hu-HU', 'id-ID', 'it-IT', 'ja-JP', 'ko-KR', 'lt-LT', 'lv-LV', 'ms-MY', 'nl-NL', 'no-NO', 'pl-PL', 'pt-BR', 'pt-PT',
	'ro-RO', 'ru-RU', 'sk-SK', 'sl-SI', 'sr-RS', 'sv-SE', 'th-TH', 'tr-TR', 'uk-UA', 'vi-VN', 'zh-CN', 'zh-HK', 'zh-TW',
];

// The country says something only when a language is there several times, or when it is not the usual one
export const isOnlyOne = (code: string): boolean => LANGUAGES.includes(code) && LANGUAGES.filter(other => other.split('-')[0] === code.split('-')[0]).length === 1;
export const chineseWriting = (country: string): string => ['TW', 'HK', 'MO'].includes(country) ? 'zh-Hant' : 'zh-Hans';

// The same language elsewhere, for what TMDB does not have in this one. Chinese keeps its writing: simplified or traditional.
// Without a country, TMDB answers with the first one.
const NEIGHBOURS: Record<string, string> = {
	'es': 'es-MX', 'es-ES': 'es-MX', 'es-MX': 'es-ES', 'fr': 'fr-CA', 'fr-FR': 'fr-CA', 'fr-CA': 'fr-FR', 'pt': 'pt-BR', 'pt-PT': 'pt-BR', 'pt-BR': 'pt-PT',
	'no': 'nb-NO', 'no-NO': 'nb-NO', 'nb': 'no-NO', 'nb-NO': 'no-NO', 'zh': 'zh-SG', 'zh-CN': 'zh-SG', 'zh-SG': 'zh-CN', 'zh-TW': 'zh-HK', 'zh-HK': 'zh-TW', 'zh-MO': 'zh-HK',
};
export function neighbourOf(code: string): string | null {
	const [language = '', country] = code.split('-');
	// Typed by hand: "fr-BE" has the texts of France, "es-AR" the ones of Mexico
	return NEIGHBOURS[code] ?? (country && language !== 'zh' ? LANGUAGES.filter(other => other !== code && other.startsWith(`${language}-`)).pop() ?? null : null);
}

// Wikidata has its own codes. The first one that has a name is taken.
const AT_WIKIDATA: Record<string, readonly string[]> = {
	'no': ['nb'], 'no-no': ['nb'], 'nb-no': ['nb'], 'pt-br': ['pt-br', 'pt'], 'fr-ca': ['fr-ca', 'fr'],
	'zh-tw': ['zh-tw', 'zh-hant', 'zh-hk'], 'zh-hk': ['zh-hk', 'zh-hant', 'zh-tw'], 'zh-mo': ['zh-mo', 'zh-hk', 'zh-hant', 'zh-tw'],
	'zh': ['zh-cn', 'zh-hans', 'zh'], 'zh-cn': ['zh-cn', 'zh-hans', 'zh'], 'zh-sg': ['zh-sg', 'zh-cn', 'zh-hans', 'zh'],
};
export const wikidataCodes = (language: string): readonly string[] =>
	AT_WIKIDATA[language.toLowerCase()] ?? [/^[a-z]{2,3}(?=$|-)/.exec(language.toLowerCase())?.[0] ?? 'en'];

// It used to be typed by hand: "français" gave everything in English without a word. '' follows Obsidian.
export function cleanLanguage(value: unknown): string {
	return typeof value === 'string' && /^[a-z]{2,3}(-[a-z]{2,4})?$/i.test(value.trim()) ? value.trim() : '';
}
