// Three titles of the watchlist for tonight. They change every day and stay the same all day long.
export interface TonightTitle {
	id: string;
	score: number;
	// Minutes
	runtime: number | null;
	genres: string[];
	// Days since it was added
	waited: number;
	planned: string | null;
}
export interface ShownTonight { date: string; ids: string[] }

export const PICKS = 3;
const KEPT_DAYS = 7;
const LONG = 140;

// From 0 to 1, always the same for the same day and title
export function drawOf(text: string): number {
	let hash = 2166136261;
	for (const letter of text) hash = Math.imul(hash ^ (letter.codePointAt(0) ?? 0), 16777619);
	hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
	return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296;
}

// The evenings before a day off
export function isLongEvening(date: string): boolean {
	const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
	return [5, 6].includes(new Date(year, month - 1, day).getDay());
}

function dayScore({ id, score, runtime, waited, planned }: TonightTitle, today: string): number {
	if (planned !== null) return planned <= today ? score + 100 : score - 3;
	const length = runtime === null ? 0 : isLongEvening(today) ? (runtime > 120 ? 0.2 : 0) : runtime > LONG ? -0.6 : runtime <= 110 ? 0.2 : 0;
	return score + length + Math.min(0.5, Math.log10(1 + Math.max(0, waited) / 30) * 0.3) + drawOf(`${today} ${id}`) * 0.9;
}

// Not the ones of the last days, as long as there is something else. Three thrillers in a row is no choice.
export function tonightPicks<T extends TonightTitle>(items: readonly T[], today: string, shown: readonly ShownTonight[]): T[] {
	if (items.length <= PICKS) return [];
	const recent = new Set(shown.filter(({ date }) => date !== today).flatMap(({ ids }) => ids));
	const left = items.map(item => ({ item, value: dayScore(item, today) - (recent.has(item.id) && !(item.planned !== null && item.planned <= today) ? 50 : 0) }));
	const picks: T[] = [];
	while (picks.length < PICKS && left.length > 0) {
		const valueOf = ({ item, value }: { item: T; value: number }) => value - 0.35 * picks.reduce((total, pick) => total + item.genres.filter(genre => pick.genres.includes(genre)).length, 0);
		const best = left.reduce((a, b) => valueOf(b) > valueOf(a) ? b : a);
		picks.push(best.item);
		left.splice(left.indexOf(best), 1);
	}
	return picks;
}

export function withShown(shown: readonly ShownTonight[], today: string, ids: string[]): ShownTonight[] {
	return [...shown.filter(({ date }) => date !== today), { date: today, ids }].sort((a, b) => a.date.localeCompare(b.date)).slice(-KEPT_DAYS);
}
