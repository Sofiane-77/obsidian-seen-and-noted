// Dates are handled as local "YYYY-MM-DD" strings. Going through toISOString() would
// shift them by a day in every time zone east of Greenwich.

export function toLocalDate(date: Date): string {
	const pad = (value: number, length = 2) => String(value).padStart(length, '0');
	return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function isValidDate(text: string): boolean {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
	if (!match) return false;
	const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
	const date = new Date(year, month - 1, day);
	return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

export function dayBefore(date: string): string {
	const day = new Date(`${date}T12:00:00`);
	day.setDate(day.getDate() - 1);
	return toLocalDate(day);
}

export function parseDate(value: unknown): string | null {
	if (value instanceof Date) {
		return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
	}
	if (typeof value !== 'string') return null;
	const text = value.trim().slice(0, 10);
	return isValidDate(text) ? text : null;
}

// A film finished at 1am belongs to the evening before when dayStartsAt is 5
export function toWatchDate(timestamp: number, dayStartsAt = 0): string {
	const date = new Date(timestamp);
	if (date.getHours() < dayStartsAt) {
		date.setDate(date.getDate() - 1);
	}
	return toLocalDate(date);
}
