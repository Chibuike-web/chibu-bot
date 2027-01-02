export interface RequestField {
	readonly label: string;
	readonly value: string;
	readonly group?: string;
	readonly item?: string;
	readonly isId: boolean;
}

interface Row {
	readonly label: string;
	readonly value: string;
}

const LONG = 80;

const ID = /^([a-z]+:\/\/)?[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const ID_TYPE = /^[a-z_]+_id$/;

const isGroup = (value: unknown): value is object =>
	value !== null && typeof value === "object" && Object.keys(value).length > 0;

const words = (key: string): string =>
	key
		.replace(/^date:(.*):start$/, "$1")
		.replace(/^date:(.*):end$/, "$1 end")
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.replace(/[_-]+/g, " ")
		.replace(/\b[A-Z](?=[a-z])/g, (first) => first.toLowerCase())
		.trim();

const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

function valueText(value: unknown): string {
	if (typeof value === "string") return value === "" ? "Empty" : value;
	if (typeof value === "number") return String(value);
	if (typeof value === "boolean") return value ? "Yes" : "No";
	return "None";
}

function collect(group: object, parent: string): Row[] {
	return Object.entries(group).flatMap(([key, value]) => {
		if (key === "properties" && isGroup(value)) return collect(value, parent);
		const name = Array.isArray(group) ? String(Number(key) + 1) : words(key);
		const label = `${parent} ${name}`.trim();
		if (Array.isArray(value) && value.length > 0 && !value.some(isGroup))
			return [{ label, value: value.map(valueText).join(", ") }];
		if (isGroup(value)) return collect(value, label);
		return [{ label, value: valueText(value) }];
	});
}

function toFields(rows: Row[], group?: string, item?: string): RequestField[] {
	const fields = rows.map(({ label, value }) => ({
		label: capitalized(label),
		value,
		group,
		item,
		isId: ID.test(value) || ID_TYPE.test(value),
	}));
	return [
		...fields.filter(({ value }) => value.length <= LONG),
		...fields.filter(({ value }) => value.length > LONG),
	];
}

function itemFields(entry: object, fallback: string, item: string): RequestField[] {
	const rows = collect(entry, "");
	const title = rows.find(({ label }) => label === "name" || label === "title");
	if (title === undefined) return toFields(rows, fallback, item);
	const rest = rows.filter((row) => row !== title);
	return toFields(rest.length === 0 ? rows : rest, title.value, item);
}

/** Never cut a value or leave a field out: these rows are what the person approves. */
export function requestFields(params: object): RequestField[] {
	const single: Row[] = [];
	const grouped: RequestField[] = [];

	for (const [key, value] of Object.entries(params)) {
		if (Array.isArray(value) && value.length > 0 && value.every(isGroup)) {
			const kind = capitalized(words(key).replace(/s$/, ""));
			grouped.push(
				...value.flatMap((entry, index) =>
					itemFields(entry, `${kind} ${index + 1}`, `${key} ${index}`),
				),
			);
		} else {
			single.push(...collect({ [key]: value }, ""));
		}
	}

	return [...toFields(single), ...grouped];
}
