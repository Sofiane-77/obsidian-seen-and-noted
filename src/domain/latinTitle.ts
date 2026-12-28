import type { TmdbDetails } from './properties';
import { normalize } from './search';

const isNotLatin = (title: string) => /(?!\p{Script=Latin})\p{L}/u.test(title);
// How contributors of TMDB name it: "Romaji", "romanized", "Romanization"
const IS_LABELLED = /romaji|romani[sz]/i;
// Words made of Japanese syllables only: "Shingeki no Kyojin", not "Attack on Titan"
const SYLLABLE = '(?:(?:[kgsztdnhbpmr]y?|sh|ch|cch|ts|tch|j|f|y|w|v|kk|ss|ssh|tt|tts|pp)?[aiueo]|n|m(?=[bmp]))';
const IS_JAPANESE = new RegExp(`^(?:${SYLLABLE})+$`);

function looksJapanese(title: string): boolean {
	const words = normalize(title).split(/[^\p{L}]+/u).filter(Boolean);
	return words.length > 0 && words.every(word => IS_JAPANESE.test(word));
}

// 進撃の巨人 -> "Shingeki no Kyojin". Empty rather than a guess, or when the original title can be read as it is.
export function latinTitle(details: TmdbDetails): string {
	const original = details.original_title || details.original_name || '';
	if (!isNotLatin(original)) return '';
	const { titles, results } = details.alternative_titles ?? {};
	const candidates = (titles ?? results ?? []).filter(({ title }) => title && /\p{L}/u.test(title) && !isNotLatin(title));
	const found = candidates.find(({ type }) => IS_LABELLED.test(type ?? ''))
		?? (details.original_language === 'ja' ? candidates.find(({ iso_3166_1: country, type, title }) => country === 'JP' && !type && looksJapanese(title)) : undefined);
	const title = found?.title.trim() ?? '';
	return normalize(title) === normalize(details.title || details.name || '') ? '' : title;
}
