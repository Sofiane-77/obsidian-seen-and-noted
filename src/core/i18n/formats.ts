import { getLanguage } from 'obsidian';

// Numbers, dates and names, the way the language of Obsidian writes them

export function isFrench(): boolean {
	return getLanguage() === 'fr';
}

export function formatDate(date: string): string {
	const [year, month, day] = date.split('-').map(Number);
	return new Date(year ?? 0, (month ?? 1) - 1, day).toLocaleDateString(getLanguage(), { day: 'numeric', month: 'short', year: 'numeric' });
}

// “25–26 Dec 2026”: what they share is written once
export function formatDates(from: string, to: string): string {
	const day = (date: string) => new Date(`${date}T12:00:00`);
	return new Intl.DateTimeFormat(getLanguage(), { day: 'numeric', month: 'short', year: 'numeric' }).formatRange(day(from), day(to));
}

export function defaultLanguage(): string {
	const language = getLanguage();
	return { fr: 'fr-FR', en: 'en-US' }[language] ?? language;
}

export function languageLabel(code: string): string {
	try {
		return new Intl.DisplayNames([getLanguage()], { type: 'language' }).of(code) ?? code;
	} catch {
		return code;
	}
}

// "Français", "Italiano": the way its speakers write it
export function ownLanguageName(code: string): string {
	try {
		const name = new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code;
		return name.charAt(0).toLocaleUpperCase(code) + name.slice(1);
	} catch {
		return code;
	}
}

// "12 March", without the year
export function formatDayMonth(date: string): string {
	return new Date(`${date}T12:00:00`).toLocaleDateString(getLanguage(), { day: 'numeric', month: 'long' });
}

export function weekdayOf(date: string): string {
	return new Date(`${date}T12:00:00`).toLocaleDateString(getLanguage(), { weekday: 'short' }).replace('.', '');
}

// 0 is Monday
export function weekdayName(day: number, format: 'short' | 'long' = 'short'): string {
	return new Date(2026, 5, 1 + day).toLocaleDateString(getLanguage(), { weekday: format }).replace('.', '');
}

// "today", "in 3 days", "in 5 weeks"
export function formatIn(days: number): string {
	const format = new Intl.RelativeTimeFormat(getLanguage(), { numeric: 'auto' });
	const size = Math.abs(days);
	return size < 14 ? format.format(days, 'day') : size < 60 ? format.format(Math.round(days / 7), 'week') : size < 365 ? format.format(Math.round(days / 30.44), 'month') : format.format(Math.round(days / 365.25), 'year');
}

// "3 months ago"
export function formatAgo(days: number): string {
	const format = new Intl.RelativeTimeFormat(getLanguage(), { numeric: 'always' });
	return days < 30 ? format.format(-days, 'day') : days < 365 ? format.format(-Math.floor(days / 30.44), 'month') : format.format(-Math.floor(days / 365.25), 'year');
}

// TMDB counts in dollars: "$187M", "187 M $"
export function formatDollars(value: number): string {
	return value.toLocaleString(getLanguage(), { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', notation: 'compact', maximumFractionDigits: 1 });
}

export function formatDuration(minutes: number): string {
	const hours = Math.floor(minutes / 60);
	const rest = Math.round(minutes % 60);
	if (hours === 0) return `${rest} min`;
	return rest === 0 || hours >= 100 ? `${hours.toLocaleString(getLanguage())} h` : `${hours} h ${String(rest).padStart(2, '0')}`;
}

// 22:47
export function formatTime(time: Date): string {
	return time.toLocaleTimeString(getLanguage(), { hour: 'numeric', minute: '2-digit' });
}

export function formatNumber(value: number, digits = 1): string {
	return value.toLocaleString(getLanguage(), { maximumFractionDigits: digits });
}

// 663123 -> "663K", "663 k"
export function formatCount(value: number): string {
	return value.toLocaleString(getLanguage(), { notation: 'compact', maximumFractionDigits: value < 10000 ? 1 : 0 });
}

// 83 -> "83%", "83 %"
export function formatPercent(value: number): string {
	return (value / 100).toLocaleString(getLanguage(), { style: 'percent' });
}

export function monthName(month: number, format: 'short' | 'long' | 'narrow'): string {
	return new Date(2026, month, 1).toLocaleDateString(getLanguage(), { month: format });
}

export function formatDay(date: string): string {
	const [year, month, day] = date.split('-').map(Number);
	const isThisYear = year === new Date().getFullYear();
	return new Date(year ?? 0, (month ?? 1) - 1, day).toLocaleDateString(getLanguage(), { weekday: 'long', day: 'numeric', month: 'long', ...(isThisYear ? {} : { year: 'numeric' }) });
}
