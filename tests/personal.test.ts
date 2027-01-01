import { describe, expect, it } from 'vitest';
import { criteriaAverage, criteriaOf, criteriaProperty, criterionName, joinCriteria, parseCriteria } from '../src/modules/screen/domain/criteria';
import { cleanFields, foundFields, guessKind, isFreeName, readField, writeField } from '../src/modules/screen/domain/fields';
import { mergeProperties } from '../src/modules/screen/domain/merge';
import { allMoods, cleanMoods, formerNames, hasMood, isInMood, matchesMoods, newMoodId, USUAL_MOODS, type Mood } from '../src/modules/screen/domain/moods';
import { parsePerson, personBody, personProperties } from '../src/modules/screen/domain/personPages';
import { parseSearch } from '../src/modules/screen/domain/search';
import { parseWidget } from '../src/modules/screen/domain/widget';
import type { Person } from '../src/modules/screen/domain/person';
import { media } from './helpers';

const usual = (id: string): Mood => {
	const found = USUAL_MOODS.find(one => one.id === id);
	if (!found) throw new Error(id);
	return found;
};

describe('moods', () => {
	it('keeps the words of before for the saved searches, unless the user gave another name', () => {
		expect(formerNames(usual('laugh'))).toEqual(['Pour rire', 'For a laugh']);
		expect([formerNames({ ...usual('laugh'), name: 'Haha' }), formerNames({ ...usual('laugh'), id: 'own-1', name: 'Calm' })]).toEqual([[], []]);
	});
	const title = (genres: string[], runtime: number | null = 120, moods: string[] | null = null) => ({ genres, runtime, moods });
	it('come from the genres, in both languages', () => {
		expect(isInMood(usual('laugh'), title(['Comedy']))).toBe(true);
		expect(isInMood(usual('laugh'), title(['Comédie']))).toBe(true);
		expect(isInMood(usual('laugh'), title(['Comedy', 'Horror']))).toBe(false);
		expect(isInMood(usual('escape'), title(['Sci-Fi & Fantasy']))).toBe(true);
		expect(isInMood(usual('laugh'), title([]))).toBe(false);
	});
	it('listen to the user first', () => {
		expect(isInMood(usual('laugh'), title(['Drama'], 120, ['laugh']))).toBe(true);
		expect(isInMood(usual('laugh'), title(['Comedy'], 120, []))).toBe(false);
	});
	it('add the length to a feeling', () => {
		expect(isInMood(usual('short'), title(['Drama'], 90))).toBe(true);
		expect(isInMood(usual('short'), title(['Drama'], 95))).toBe(false);
		expect(isInMood(usual('short'), title(['Drama'], null))).toBe(false);
		const chosen = [usual('laugh'), usual('moving'), usual('short')];
		expect(matchesMoods(chosen, title(['Drama'], 90))).toBe(true);
		expect(matchesMoods(chosen, title(['Drama'], 130))).toBe(false);
		expect(matchesMoods(chosen, title(['Western'], 90))).toBe(false);
		expect(matchesMoods([], title([]))).toBe(true);
	});
	it('keep the words of a renamed one', () => {
		const own: Mood = { id: 'own-1', name: 'Dimanche', genres: [], without: [], length: 0, isShown: true, former: ['Pluie'] };
		expect(hasMood(['pluie'], own)).toBe(true);
		expect(hasMood(['Lundi'], own)).toBe(false);
		expect(newMoodId([own])).toBe('own-2');
	});
	it('survive a broken file and are never the same objects', () => {
		expect(cleanMoods('x')).toBeNull();
		expect(cleanMoods([null, 3, { id: 'own-1' }, { id: 'light', genres: [1, 'Comedy'], length: 'x' }])).toEqual([{ id: 'light', name: '', genres: ['Comedy'], without: [], length: 0, isShown: true }]);
		allMoods(null)[0]?.genres.push('War');
		expect(USUAL_MOODS[0]?.genres).not.toContain('War');
	});
});

describe('criteria', () => {
	it('are lines anyone can read', () => {
		const lines = criteriaProperty(['Musique · 3/5', 'à revoir'], 'Scénario', 4.5, ['Scénario', 'Musique']);
		expect(lines).toEqual(['Scénario · 4.5/5', 'Musique · 3/5', 'à revoir']);
		expect(parseCriteria(lines)).toEqual([{ name: 'Scénario', rating: 4.5 }, { name: 'Musique', rating: 3 }]);
		expect(criteriaProperty(lines, 'scenario', 2, ['Scénario'])?.[0]).toBe('scenario · 2/5');
		expect(criteriaProperty(['Musique · 3/5'], 'Musique', null, [])).toBeUndefined();
		expect(parseCriteria('Jeu · 4,5/5')).toEqual([{ name: 'Jeu', rating: 4.5 }]);
		expect(parseCriteria(['Jeu · 9/5', 'Jeu', 4, null])).toEqual([]);
		expect(criterionName(' Son · image ')).toBe('Son image');
	});
	it('have an average and keep the ones no longer asked', () => {
		expect(criteriaAverage([])).toBeNull();
		expect(criteriaAverage([{ name: 'a', rating: 4 }, { name: 'b', rating: 3 }])).toBe(3.5);
		expect(criteriaOf(['Jeu'], [{ name: 'jeu', rating: 3 }, { name: 'Son', rating: 3 }])).toEqual(['Jeu', 'Son']);
	});
	it('are joined when two notes become one', () => {
		expect(joinCriteria({ rating_details: ['Jeu · 4/5'] }, { rating_details: ['Jeu · 1/5', 'Son · 2/5'] })).toEqual(['Jeu · 4/5', 'Son · 2/5']);
		expect(joinCriteria({ rating_details: ['Jeu · 4/5'] }, { rating_details: ['Jeu · 1/5'] })).toBeNull();
	});
});

describe('fields of the user', () => {
	it('cannot take one of ours', () => {
		expect(isFreeName('priority')).toBe(true);
		for (const name of ['', 'rating', 'Status', 'tags', 'moods', 'rating_details']) expect(isFreeName(name)).toBe(false);
		expect(isFreeName('Note', { Rating: 'Note' })).toBe(false);
	});
	it('leave alone what they cannot hold', () => {
		expect(readField('text', { a: 1 })).toBeUndefined();
		expect(readField('text', ['a', 'b'])).toBeUndefined();
		expect(readField('text', ['a'])).toBe('a');
		expect(readField('number', '3,5')).toBe(3.5);
		expect(readField('number', 0)).toBe(0);
		expect(readField('number', 'three')).toBeUndefined();
		expect(readField('yes', 'non')).toBe(false);
		expect(readField('yes', 'maybe')).toBeUndefined();
		expect(readField('list', 'a, b')).toEqual(['a', 'b']);
		expect(readField('list', null)).toEqual([]);
		expect(readField('date', '2026-12-31')).toBe('2026-12-31');
		expect(readField('date', 'soon')).toBeUndefined();
	});
	it('take an empty property away, not a no nor a zero', () => {
		expect([writeField(''), writeField([]), writeField(null)]).toEqual([undefined, undefined, undefined]);
		expect([writeField(false), writeField(0)]).toEqual([false, 0]);
	});
	it('are found in the notes with their kind', () => {
		expect(guessKind([true, false]).kind).toBe('yes');
		expect(guessKind([1, 2]).kind).toBe('number');
		expect(guessKind(['2026-01-02']).kind).toBe('date');
		expect(guessKind(['High', 'Low', 'High', 'Low'])).toEqual({ kind: 'choice', options: ['High', 'Low'] });
		expect(guessKind(['one', 'two', 'three', 'four']).kind).toBe('text');
		expect(guessKind([null, '']).kind).toBe('text');
		const found = foundFields([{ Title: 'a', priority: 'x', old: 1 }, { priority: 'y', shelf: 2, deep: { a: 1 } }], {}, { Rating: ['old'] });
		expect(found.map(({ name, count }) => [name, count])).toEqual([['priority', 2], ['shelf', 1]]);
	});
	it('survive a broken file', () => {
		expect(cleanFields(null)).toEqual([]);
		expect(cleanFields([null, { name: 'Rating' }, { name: 'shelf', kind: 'x', type: 'Book', options: [1, 'a'] }])).toEqual([{ name: 'shelf', label: '', kind: 'text', options: ['a'], type: '' }]);
	});
	it('are kept when two notes become one', () => {
		expect(JSON.stringify(mergeProperties({ Title: 'Heat' }, { Title: 'Heat', shelf: 'B2' }))).toContain('B2');
	});
});

describe('the note of a person', () => {
	const person: Person = { id: 7, name: 'Michael "M" Mann', photoPath: '/p.jpg', biography: 'One.\n\nTwo.', born: '1943-02-05', died: null, credits: [] } as unknown as Person;
	const words = { titles: 'In my library', links: ['[[Heat]] (1995)'] };
	it('is recognized by its number', () => {
		const properties = personProperties(person, ['photo']);
		expect(properties).toMatchObject({ person_id: 7, born: '1943-02-05', photo: 'https://image.tmdb.org/t/p/w500/p.jpg' });
		expect(properties).not.toHaveProperty('died');
		expect(personProperties(person, [])).not.toHaveProperty('photo');
		expect(parsePerson(properties)).toBe(7);
		expect(parsePerson({ person_id: 7 })).toBeNull();
		expect(parsePerson(undefined)).toBeNull();
	});
	it('has only what was chosen', () => {
		expect(personBody(person, [], 'none', words)).toBe('');
		expect(personBody(person, ['biography'], 'none', words)).toBe('> One.\n>\n> Two.\n\n');
		expect(personBody(person, [], 'links', words)).toContain('- [[Heat]] (1995)');
		expect(personBody(person, [], 'links', { ...words, links: [] })).toBe('');
	});
	it('finds the titles of the library', () => {
		const body = personBody({ ...person, name: 'Al Pacino' }, [], 'posters', words);
		const options = parseWidget(/```seen-and-noted\n([\s\S]*?)\n```/.exec(body)?.[1] ?? '');
		expect(options).toMatchObject({ show: 'posters', sort: 'release', unknown: [] });
		const matches = parseSearch(options.search);
		expect(matches(media({ Cast: ['Al Pacino', 'Robert De Niro'] }))).toBe(true);
		expect(matches(media({ Director: 'Al Pacino' }))).toBe(true);
		expect(matches(media({ Cast: ['Al Capone'] }))).toBe(false);
	});
});
