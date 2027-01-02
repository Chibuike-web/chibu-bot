type Avatar = { label: string; photo: string };

function draw(background: string, shapes: string): string {
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="${background}" d="M0 0h64v64H0z"/>${shapes}</svg>`;
	return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export const avatars: Avatar[] = [
	{
		label: "Sun",
		photo: draw(
			"#2f7f79",
			`<circle cx="32" cy="40" r="15" fill="#eeb044"/><path stroke="#eeb044" stroke-width="4" stroke-linecap="round" d="M32 12v6M12 20l4.5 4.5M52 20l-4.5 4.5"/><path fill="#cfe6e0" d="M0 42h64v22H0z"/>`,
		),
	},
	{
		label: "Moon",
		photo: draw(
			"#3d2c25",
			`<path fill="#f3d9b1" d="M38 14a19 19 0 1 0 13 29 16 16 0 0 1-13-29z"/><circle cx="48" cy="20" r="2.5" fill="#eeb044"/><circle cx="14" cy="16" r="2" fill="#fffaf0"/>`,
		),
	},
	{
		label: "Mountain",
		photo: draw(
			"#f3d9b1",
			`<circle cx="45" cy="20" r="7" fill="#c6613f"/><path fill="#5fa59d" d="M22 64l20-30 22 30z"/><path fill="#2f7f79" d="M-6 64l30-42 30 42z"/><path fill="#fffaf0" d="M24 22l8.6 12-4.6-1.5-4 3.5-4-3.5-4.6 1.5z"/>`,
		),
	},
	{
		label: "Wave",
		photo: draw(
			"#cfe6e0",
			`<circle cx="32" cy="24" r="9" fill="#c6613f"/><path fill="#5fa59d" d="M0 34q8-6 16 0t16 0 16 0 16 0v30H0z"/><path fill="#2f7f79" d="M0 46q8-6 16 0t16 0 16 0 16 0v18H0z"/>`,
		),
	},
	{
		label: "Leaf",
		photo: draw(
			"#eeb044",
			`<path fill="#2f7f79" d="M17 47C11 26 27 13 50 14c1 23-12 39-33 33z"/><path stroke="#cfe6e0" stroke-width="3" stroke-linecap="round" fill="none" d="M13 51l24-24M26 38V28M26 38h10"/>`,
		),
	},
	{
		label: "Flower",
		photo: draw(
			"#a34c2f",
			`<g fill="#fffaf0"><circle cx="32" cy="19" r="9"/><circle cx="44.4" cy="28" r="9"/><circle cx="39.6" cy="42.5" r="9"/><circle cx="24.4" cy="42.5" r="9"/><circle cx="19.6" cy="28" r="9"/></g><circle cx="32" cy="32" r="7" fill="#eeb044"/>`,
		),
	},
	{
		label: "Coffee",
		photo: draw(
			"#c6613f",
			`<path stroke="#f3d9b1" stroke-width="3" stroke-linecap="round" fill="none" d="M27 13q-3 4 0 8M36 13q-3 4 0 8"/><circle cx="46" cy="35" r="6" stroke="#fffaf0" stroke-width="4" fill="none"/><path fill="#fffaf0" d="M17 27h29v12a10 10 0 0 1-10 10h-9a10 10 0 0 1-10-10z"/>`,
		),
	},
];

export function defaultAvatar(email: string): string {
	let sum = 0;
	for (const letter of email) sum += letter.charCodeAt(0);
	return avatars[sum % avatars.length]!.photo;
}
