export interface RequestField {
	readonly label: string;
	readonly value: string;
}

const LONG = 80;

const isGroup = (value: unknown): value is object =>
	value !== null && typeof value === "object" && Object.keys(value).length > 0;

const words = (key: string): string =>
	key
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.replace(/[_-]+/g, " ")
		.replace(/\b[A-Z](?=[a-z])/g, (first) => first.toLowerCase())
		.trim();

function valueText(value: unknown): string {
	if (typeof value === "string") return value === "" ? "Empty" : value;
	if (typeof value === "number") return String(value);
	if (typeof value === "boolean") return value ? "Yes" : "No";
	return "None";
}

function collect(group: object, parent: string): RequestField[] {
	return Object.entries(group).flatMap(([key, value]) => {
		const name = Array.isArray(group) ? String(Number(key) + 1) : words(key);
		const label = `${parent} ${name}`.trim();
		if (Array.isArray(value) && value.length > 0 && !value.some(isGroup))
			return [{ label, value: value.map(valueText).join(", ") }];
		if (isGroup(value)) return collect(value, label);
		return [{ label, value: valueText(value) }];
	});
}

/** Never cut a value or leave a field out: these rows are what the person approves. */
export function requestFields(params: object): RequestField[] {
	const fields = collect(params, "").map(({ label, value }) => ({
		label: label.charAt(0).toUpperCase() + label.slice(1),
		value,
	}));
	return [
		...fields.filter(({ value }) => value.length <= LONG),
		...fields.filter(({ value }) => value.length > LONG),
	];
}
