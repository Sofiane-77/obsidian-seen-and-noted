import esbuild from 'esbuild';

const production = process.argv[2] === 'production';
const options = {
	entryPoints: ['src/modules/screen/module.ts'],
	bundle: true,
	external: ['obsidian', 'electron'],
	loader: { '.svg': 'dataurl' },
	format: 'cjs',
	target: 'es2021',
	outfile: 'main.js',
	minify: production,
	sourcemap: production ? false : 'inline',
	logLevel: 'info',
};

if (production) {
	await esbuild.build(options);
} else {
	await (await esbuild.context(options)).watch();
}
