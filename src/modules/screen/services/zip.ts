import type { TextFile } from '../domain/importedTitle';

const MAX_SIZE = 300 * 1024 * 1024;

// The exports of MyAnimeList: one compressed file, without the list of a zip
export async function gunzip(file: Blob): Promise<string> {
	const reader = file.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
	const parts: BlobPart[] = [];
	let left = MAX_SIZE;
	for (let next = await reader.read(); !next.done; next = await reader.read()) {
		left -= next.value.byteLength;
		if (left < 0) throw new Error('File too large');
		parts.push(next.value);
	}
	return new Blob(parts).text();
}

// .md: the pages of Notion
const TEXT_FILES = /\.(csv|json|tsv|txt|xml|bak|md)$/i;

// Reads the text files of a zip archive, with what the browser already knows how to do
export function readZip(buffer: ArrayBuffer, wanted = TEXT_FILES): Promise<TextFile[]> {
	return readArchive(buffer, { left: MAX_SIZE }, false, wanted);
}

// Notion puts its zip in another one. "left" is shared, so that a small file cannot hide a huge one.
async function readArchive(buffer: ArrayBuffer, budget: { left: number }, isInside: boolean, wanted: RegExp): Promise<TextFile[]> {
	const view = new DataView(buffer);
	let end = buffer.byteLength - 22;
	while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
	if (end < 0) throw new Error('Not a zip file');

	const files: TextFile[] = [];
	const count = view.getUint16(end + 10, true);
	let entry = view.getUint32(end + 16, true);
	for (let i = 0; i < count; i++) {
		if (view.getUint32(entry, true) !== 0x02014b50) throw new Error('Damaged zip file');
		const method = view.getUint16(entry + 10, true);
		const size = view.getUint32(entry + 20, true);
		const nameLength = view.getUint16(entry + 28, true);
		const name = new TextDecoder().decode(new Uint8Array(buffer, entry + 46, nameLength));
		const local = view.getUint32(entry + 42, true);
		const isArchive = !isInside && /\.zip$/i.test(name);
		if ((isArchive || wanted.test(name)) && !name.startsWith('__MACOSX')) {
			budget.left -= view.getUint32(entry + 24, true);
			if (budget.left < 0) throw new Error('Zip file too large');
			// The lengths of the local header can differ from the ones of the directory
			const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
			const data = new Blob([new Uint8Array(buffer, start, size)]);
			if (method !== 0 && method !== 8) throw new Error(`Unknown compression in ${name}`);
			const stream = method === 0 ? data.stream() : data.stream().pipeThrough(new DecompressionStream('deflate-raw'));
			const content = new Response(stream);
			if (!isArchive) files.push({ name, text: await content.text() });
			// One damaged archive does not hide the other files
			else files.push(...(await readArchive(await content.arrayBuffer(), budget, true, wanted).catch(() => [])).map(file => ({ name: `${name.replace(/\.zip$/i, '')}/${file.name}`, text: file.text })));
		}
		entry += 46 + nameLength + view.getUint16(entry + 30, true) + view.getUint16(entry + 32, true);
	}
	return files;
}
