// From the mark of a country ("PG-13", "TV-MA", "U") to the age it stands for. 0: everyone.

export interface RawAges {
	release_dates?: { results?: { iso_3166_1: string; release_dates?: { certification?: string; type?: number; release_date?: string }[] }[] };
	content_ratings?: { results?: { iso_3166_1: string; rating?: string }[] };
}
export interface AgeRating { age: number; mark: string; country: string }

const EVERYONE = ['U', 'G', 'TP', 'T', 'AL', 'L', 'S', 'ALL', 'KN', 'BTL', 'APTA', 'TOUS PUBLICS', 'TV-Y', 'TV-G'];
// Letters without an age in them. The same one can mean two things: A is for all in Spain and for adults in India.
const LETTERS: Record<string, Record<string, number>> = {
	US: { 'PG': 8, 'TV-PG': 8, 'R': 17, 'NC-17': 18, 'TV-MA': 17 },
	CA: { PG: 8, C: 0, R: 18, A: 18 },
	GB: { PG: 8 },
	IE: { PG: 8 },
	AU: { PG: 8, M: 15 },
	NZ: { PG: 8, M: 16 },
	IN: { UA: 12, A: 18 },
	ES: { A: 0 }, DK: { A: 0 }, NO: { A: 0 },
};
// Asked in this order when the country of the user says nothing
const OTHERS = ['FR', 'DE', 'GB', 'US'];
const IN_THEATERS = 3;

export function ageOf(mark: string, country: string): number | null {
	const text = mark.trim().toUpperCase();
	const known = LETTERS[country]?.[text];
	if (known !== undefined) return known;
	const [digits] = /\d+/.exec(text) ?? [];
	if (digits) return Number(digits) <= 21 ? Number(digits) : null;
	return EVERYONE.includes(text) ? 0 : null;
}

export function ageRating({ release_dates, content_ratings }: RawAges, country: string): AgeRating | null {
	const marksOf = (code: string) => [
		// The one of the theaters first: a disc can have another
		...(release_dates?.results ?? []).filter(({ iso_3166_1 }) => iso_3166_1 === code).flatMap(result => result.release_dates ?? [])
			.sort((a, b) => Number(b.type === IN_THEATERS) - Number(a.type === IN_THEATERS)).map(({ certification }) => certification ?? ''),
		...(content_ratings?.results ?? []).filter(({ iso_3166_1 }) => iso_3166_1 === code).map(({ rating }) => rating ?? ''),
	];
	for (const code of new Set([country, ...OTHERS])) {
		for (const mark of marksOf(code)) {
			const age = ageOf(mark, code);
			if (age !== null) return { age, mark: mark.trim(), country: code };
		}
	}
	return null;
}

// What someone of this age can watch. An unknown age is not a yes.
export const isForAge = (age: number | null | undefined, limit: number) => age !== null && age !== undefined && age <= limit;
