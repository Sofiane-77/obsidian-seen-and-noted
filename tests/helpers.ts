import { parseMedia, type Media } from '../src/modules/screen/domain/media';
import { type Frontmatter } from '../src/modules/screen/domain/frontmatter';

export function media(values: Frontmatter = {}, path = 'Films/Heat (TMDB-M949).md'): Media {
	const parsed = parseMedia(path, { Title: 'Heat', Type: 'Movie', Status: 'Watched', 'TMDB ID': 949, ...values });
	if (!parsed) throw new Error('Not a title');
	return parsed;
}
