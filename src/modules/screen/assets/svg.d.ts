// Put in main.js as an address that an image can show
declare module '*.svg' {
	const address: string;
	export default address;
}
