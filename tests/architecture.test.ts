import { readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';

// Who may import whom. A type counts like the rest, except in the cycles: it is gone once built.
// The lists of what is still wrong can only get shorter.

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const MAIN = 'main.ts';

interface Import { from: string; to: string; isType: boolean }

const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).map(path => path.replace(/\\/g, '/')).filter(path => path.endsWith('.ts') && !path.endsWith('.d.ts')).sort();
const known = new Set(files);

function isType(node: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
	if (ts.isExportDeclaration(node)) return node.isTypeOnly;
	const clause = node.importClause;
	if (!clause) return false;
	const names = clause.namedBindings;
	return clause.isTypeOnly || (!clause.name && names !== undefined && ts.isNamedImports(names) && names.elements.every(element => element.isTypeOnly));
}

// A file of src by its path, anything else by the name it is imported with
function importsOf(from: string): Import[] {
	const found: Import[] = [];
	const visit = (node: ts.Node): void => {
		const isStatement = ts.isImportDeclaration(node) || ts.isExportDeclaration(node);
		const isCall = ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword;
		const target = isStatement ? node.moduleSpecifier : isCall ? node.arguments[0] : undefined;
		if (target && ts.isStringLiteral(target)) {
			const path = target.text.startsWith('.') ? posix.join(posix.dirname(from), target.text) : target.text;
			found.push({ from, to: [`${path}.ts`, `${path}/index.ts`].find(file => known.has(file)) ?? path, isType: isStatement && isType(node) });
		}
		ts.forEachChild(node, visit);
	};
	visit(ts.createSourceFile(from, readFileSync(SRC + from, 'utf8'), ts.ScriptTarget.Latest));
	return found;
}

const imports = files.flatMap(importsOf);
const partOf = (path: string) => /^(core|modules\/[^/]+)\//.exec(path)?.[1] ?? '';
const domainOf = (path: string) => /^modules\/[^/]+\/domain\//.exec(path)?.[0] ?? '';
const wrong = (rule: (item: Import) => boolean) => imports.filter(rule).map(({ from, to }) => `${from} -> ${to}`);

// Groups of files that need each other to start
function cycles(): string[][] {
	const next = new Map(files.map(file => [file, imports.filter(({ from, to, isType }) => from === file && !isType && known.has(to)).map(({ to }) => to)]));
	const reached = new Map(files.map(file => {
		const seen = new Set<string>();
		const waiting = [file];
		for (let current = waiting.pop(); current !== undefined; current = waiting.pop()) for (const to of next.get(current) ?? []) if (!seen.has(to)) {
			seen.add(to);
			waiting.push(to);
		}
		return [file, seen];
	}));
	const groups = files.filter(file => reached.get(file)?.has(file)).map(file => files.filter(other => reached.get(file)?.has(other) && reached.get(other)?.has(file)));
	return groups.filter((group, i) => groups.findIndex(([first]) => first === group[0]) === i);
}

describe('who may import whom', () => {
	test('every file has a place', () => {
		expect(files.filter(file => file !== MAIN && !partOf(file))).toEqual([]);
		expect(imports.length).toBeGreaterThan(files.length);
	});

	test('the core knows no module', () => {
		expect(wrong(({ from, to }) => partOf(from) === 'core' && known.has(to) && partOf(to) !== 'core')).toEqual([]);
	});

	test('a module knows no other module', () => {
		expect(wrong(({ from, to }) => partOf(from).startsWith('modules/') && partOf(to).startsWith('modules/') && partOf(from) !== partOf(to))).toEqual([]);
	});

	test('nobody imports main.ts, even for a type', () => {
		expect(wrong(({ to }) => to === MAIN)).toEqual([]);
	});

	test('only main.ts knows the modules', () => {
		expect(wrong(({ from, to }) => from !== MAIN && !partOf(from).startsWith('modules/') && partOf(to).startsWith('modules/'))).toEqual([]);
	});

	test('the domain only knows itself and the core', () => {
		expect(wrong(({ from, to }) => domainOf(from) !== '' && domainOf(to) !== domainOf(from) && partOf(to) !== 'core')).toEqual([]);
	});

	// The navigator opens the screens for them. The list of what is left can only get shorter.
	test('a service does not load the interface', () => {
		expect(wrong(({ from, to, isType }) => !isType && from.includes('/services/') && to.includes('/ui/'))).toEqual([
			'modules/screen/services/changes.ts -> modules/screen/ui/stars.ts',
			'modules/screen/services/dailyReader.ts -> modules/screen/ui/view.ts',
		]);
	});

	// Kinds of notes and their sources are not their business
	test('what writes a note knows no kind of note', () => {
		const files = ['domain/frontmatter.ts', 'domain/propertyMap.ts', 'services/noteStore.ts'];
		expect(files.filter(file => /Movie|Series|TMDB/.test(readFileSync(`${SRC}modules/screen/${file}`, 'utf8')))).toEqual([]);
	});

	test('every window of a module is closed with it', () => {
		const free = files.filter(file => partOf(file).startsWith('modules/') && /extends (Modal|SuggestModal|FuzzySuggestModal)\b/.test(readFileSync(SRC + file, 'utf8')));
		expect(free).toEqual([]);
	});

	test('no new cycle', () => {
		const screen = (folder: string, names: string[]) => names.map(name => `modules/screen/${folder}/${name}.ts`);
		expect(cycles()).toEqual([
			screen('domain', ['anime', 'formats', 'imports', 'kept', 'netflix', 'notion', 'simkl', 'table', 'tvTime']),
			screen('ui', ['components', 'listModals']),
			screen('ui', ['resumeModal', 'resumeRow']),
			screen('ui', ['warningModals', 'warningPanel']),
		]);
	});
});
