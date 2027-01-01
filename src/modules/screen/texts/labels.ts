import { getLanguage } from 'obsidian';
import { formatNumber, isFrench } from '../../../core/i18n/formats';
import { countryName } from '../domain/countries';
import { chineseWriting, isOnlyOne } from '../domain/languages';
import { isUsualMood, type Mood } from '../domain/moods';
import { inScale, outOf } from '../domain/rating';
import { warningIn } from '../domain/warnings';
import { en } from './en';
import { t, type Key } from './t';

// The words for the values kept in the notes

let ownStatusNames: () => Record<string, string> = () => ({});

export function nameStatuses(names: () => Record<string, string>): void {
	ownStatusNames = names;
}

export function usualStatusLabel(status: string): string {
	const key = `status.${status}`;
	return key in en ? t(key as Key) : status;
}

// The name chosen by the user first. Statuses typed by hand are shown as they are
export function statusLabel(status: string): string {
	return ownStatusNames()[status] || usualStatusLabel(status);
}

export const moodName = ({ id, name }: Pick<Mood, 'id' | 'name'>): string => name || (isUsualMood(id) ? t(`mood.${id}`) : id);

// "Italian", "Spanish (Mexico)", "Traditional Chinese (Hong Kong)". Obsidian alone says "European Spanish" next to "French (France)".
export function languageLabel(code: string): string {
	try {
		const here = [getLanguage()];
		const [language = '', country = ''] = code.split('-');
		const named = new Intl.DisplayNames(here, { type: 'language' });
		if (isOnlyOne(code)) return named.of(language) ?? code;
		// The short name, or Hong Kong has its whole status
		if (language === 'zh' && country.length === 2) return `${named.of(chineseWriting(country)) ?? code} (${new Intl.DisplayNames(here, { type: 'region', style: 'short' }).of(country) ?? country})`;
		return new Intl.DisplayNames(here, { type: 'language', languageDisplay: 'standard' }).of(code) ?? code;
	} catch {
		return code;
	}
}

export const warningLabel = (name: string): string => warningIn(name, isFrench());

// 0: everyone
export const ageLabel = (age: number) => age <= 0 ? t('everyone') : t('fromAge', { age });

export const countryLabel = (code: string) => countryName(code, getLanguage());

// The number alone, on the scale of the user
export const ratingNumber = (rating: number, digits = 1) => formatNumber(inScale(rating), digits);

// “4.5 ★” or “9/10”
export const formatRating = (rating: number) => outOf() === 5 ? `${ratingNumber(rating)} ★` : `${ratingNumber(rating)}/10`;

// In a sentence: “4.5” or “9/10”
export const ratingText = (rating: number) => outOf() === 5 ? ratingNumber(rating) : formatRating(rating);
