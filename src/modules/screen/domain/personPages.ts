import { pictureUrl } from './poster';
import type { Person } from '../providers/tmdb';
import { toNumber, type Frontmatter } from './media';

// The note of a person, made only when it is asked for. It can be renamed and moved: its number says who it is about.
export const PERSON_PARTS = ['photo', 'biography'] as const;
export type PersonPart = typeof PERSON_PARTS[number];
// What was seen with them: posters that follow the library, links that stay as they are or nothing
export const PERSON_TITLES = ['posters', 'links', 'none'] as const;
export type PersonTitles = typeof PERSON_TITLES[number];

export const tmdbPersonUrl = (id: number) => `https://www.themoviedb.org/person/${id}`;

export function parsePerson(properties: Frontmatter | undefined): number | null {
	if (properties?.['seen-and-noted'] !== 'person') return null;
	return toNumber(properties['person_id']);
}

export function personProperties({ id, name, photoPath, born, died }: Person, parts: readonly PersonPart[]): Frontmatter {
	return {
		'seen-and-noted': 'person', name, person_id: id,
		...(born ? { born } : {}), ...(died ? { died } : {}),
		...(photoPath && parts.includes('photo') ? { photo: pictureUrl(photoPath, 'w500') } : {}),
		url: tmdbPersonUrl(id),
	};
}

interface Words { titles: string; links: string[] }

// The name is quoted in the search: it can have a space and never a quote
const searchOf = (name: string) => name.replace(/"/g, '');

export function personBody({ name, photoPath, biography }: Person, parts: readonly PersonPart[], titles: PersonTitles, { titles: heading, links }: Words): string {
	const blocks: string[] = [];
	if (photoPath && parts.includes('photo')) blocks.push(`![${name.replace(/[[\]|]/g, '')}|200](https://image.tmdb.org/t/p/w342${photoPath})`);
	const text = biography.trim();
	if (text && parts.includes('biography')) blocks.push(text.split(/\n+/).map(line => `> ${line.trim()}`).join('\n>\n'));
	if (titles === 'posters') blocks.push(`## ${heading}\n\n\`\`\`seen-and-noted\nshow: posters\nsearch: actor:"${searchOf(name)}" | director:"${searchOf(name)}" | writer:"${searchOf(name)}"\nsort: release\nlimit: 100\n\`\`\``);
	else if (titles === 'links' && links.length > 0) blocks.push(`## ${heading}\n\n${links.map(link => `- ${link}`).join('\n')}`);
	return blocks.length > 0 ? `${blocks.join('\n\n')}\n\n` : '';
}
