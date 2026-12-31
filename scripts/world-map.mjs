// Writes src/modules/screen/domain/worldMap.ts: the shape of each country, for the year in review.
// npm install --no-save world-atlas topojson-client d3-geo world-countries && node scripts/world-map.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const from = createRequire(`${process.argv[2] ?? process.cwd()}/package.json`);
const load = name => import(pathToFileURL(from.resolve(name)).href);
const { geoCentroid, geoPath, geoProjection } = await load('d3-geo');
const { feature } = await load('topojson-client');
const read = name => JSON.parse(readFileSync(from.resolve(name), 'utf8'));
const codes = new Map(read('world-countries/countries.json').map(({ ccn3, cca2 }) => [Number(ccn3), cca2]));
const countries = size => {
	const world = read(`world-atlas/countries-${size}.json`);
	return feature(world, world.objects.countries).features.filter(({ properties }) => properties.name !== 'Antarctica').map(item => ({ code: codes.get(Number(item.id)) ?? '', item }));
};

const WIDTH = 1400;
const [NORTH, SOUTH] = [78, -56];
// Miller: the shapes everybody knows, with Europe larger than on an equal-area map. Cut in the Bering Strait.
const miller = geoProjection((x, y) => [x, 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * y))]).rotate([-11, 0]).scale(WIDTH / (2 * Math.PI)).translate([0, 0]).precision(0.5);
const top = miller([11, NORTH])[1];
const height = Math.round(miller([11, SOUTH])[1] - top);
const projection = miller.translate([WIDTH / 2, -top]).clipExtent([[0, 0], [WIDTH, height]]);

// Whole numbers, each one from the point before: twice shorter
function shorten(path) {
	return path.split('M').slice(1).map(ring => {
		const points = ring.replace('Z', '').split('L').map(point => point.split(',').map(value => Math.round(Number(value)))).filter(([x, y], i, all) => i === 0 || x !== all[i - 1][0] || y !== all[i - 1][1]);
		if (points.length < 4) return '';
		return `M${points[0].join(' ')}l${points.slice(1).map(([x, y], i) => `${x - points[i][0]} ${y - points[i][1]}`).join(' ').replace(/ -/g, '-')}z`;
	}).join('');
}

const shapes = new Map();
const add = (code, geometry) => {
	const path = shorten(geoPath(projection)(geometry) ?? '');
	if (path) shapes.set(code, (shapes.get(code) ?? '') + path);
};
for (const { code, item } of countries('110m')) {
	if (code !== 'FR') add(code, item);
	// Natural Earth draws French Guiana with France: a film from Paris must not light it
	else for (const coordinates of item.geometry.coordinates) {
		const polygon = { type: 'Polygon', coordinates };
		add(geoCentroid(polygon)[1] < 40 ? 'GF' : 'FR', polygon);
	}
}
// Too small for a shape: Hong Kong, Singapore, Malta…
const points = countries('50m').filter(({ code }) => code && !shapes.has(code)).map(({ code, item }) => [code, projection(geoCentroid(item)).map(Math.round)])
	.filter(([, [x, y]]) => x >= 0 && x <= WIDTH && y >= 0 && y <= height);

const text = `// Made by scripts/world-map.mjs from Natural Earth, which is in the public domain.
export const MAP_WIDTH = ${WIDTH};
export const MAP_HEIGHT = ${height};
// SVG paths by country. Without a code: the places that have none.
export const MAP_SHAPES: Record<string, string> = {
${Array.from(shapes, ([code, path]) => `\t${code || "''"}: '${path}',`).sort().join('\n')}
};
// The ones too small to have a shape
export const MAP_POINTS: Record<string, [x: number, y: number]> = {
${points.map(([code, [x, y]]) => `\t${code}: [${x}, ${y}],`).sort().join('\n')}
};
`;
writeFileSync('src/modules/screen/domain/worldMap.ts', text);
console.log({ height, shapes: shapes.size, points: points.length, size: text.length });
