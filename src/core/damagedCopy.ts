import type { DataAdapter } from 'obsidian';

const isSame = (a: ArrayBuffer, b: ArrayBuffer) => {
	const [left, right] = [new Uint8Array(a), new Uint8Array(b)];
	return left.length === right.length && left.every((byte, i) => byte === right[i]);
};

// Keeps a file that cannot be read next to it. The first copy is never written over: it has often the most to give.
// The second one holds the latest. Null: no copy could be made. isNew: there was none of this content yet.
export async function keepCopy(adapter: DataAdapter, path: string, data: ArrayBuffer): Promise<{ copy: string; isNew: boolean } | null> {
	const copies = ['-damaged', '-damaged-latest'].map(suffix => path.replace(/\.json$/, `${suffix}.json`));
	const [first = '', latest = ''] = copies;
	const holds = async (copy: string) => await adapter.exists(copy) && isSame(data, await adapter.readBinary(copy));
	let copy = '';
	try {
		for (const other of copies) if (await holds(other)) return { copy: other, isNew: false };
		copy = await adapter.exists(first) ? latest : first;
		await adapter.writeBinary(copy, data);
		// Read back: a copy cut short is none
		if (await holds(copy)) return { copy, isNew: true };
	} catch {
		// Removed below
	}
	// Half a copy must not take the place of a whole one
	if (copy) await adapter.remove(copy).catch(() => {});
	return null;
}
