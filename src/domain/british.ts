// The texts are in American English. Obsidian in "English (GB)" gets these words instead.
const WORDS: Record<string, string> = {
	movie: 'film', movies: 'films', theater: 'cinema', theaters: 'cinemas', color: 'colour', colors: 'colours', favorite: 'favourite', favorites: 'favourites',
	customize: 'customise', recognize: 'recognise', recognizes: 'recognises', recognized: 'recognised', gray: 'grey', 'over the weekend': 'at the weekend', 'january 1': '1 January',
};
// "Movie and TV show tracker" is the name of another plugin
const AMERICAN = new RegExp(`\\b(${Object.keys(WORDS).join('|')})\\b(?! and TV show tracker)`, 'gi');

export function toBritish(text: string): string {
	return text.replace(AMERICAN, found => {
		const word = WORDS[found.toLowerCase()] ?? found;
		return /^[A-Z]/.test(found) ? word.charAt(0).toUpperCase() + word.slice(1) : word;
	});
}
