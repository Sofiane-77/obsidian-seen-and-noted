import type { SearchResult } from './searchResult';

export interface Person {
	id: number;
	name: string;
	photoPath: string | null;
	born: string | null;
	died: string | null;
	biography: string;
	credits: (SearchResult & { role: string; isCast: boolean; isSelf: boolean; date: string | null })[];
}
