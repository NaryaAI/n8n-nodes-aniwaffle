import type {
	ILoadOptionsFunctions,
	INodeListSearchItems,
	INodeListSearchResult,
} from 'n8n-workflow';

import { aniwaffleError, aniwaffleRequest } from './api';
import { MAX_LIST_BYTES } from './client';

interface Model {
	id: string;
	name: string;
}

interface Voice extends Model {
	commercial_use?: string;
	output_formats?: string[];
}

async function getList<T extends Model>(
	this: ILoadOptionsFunctions,
	name: 'models' | 'voices',
): Promise<T[]> {
	const { body, statusCode, requestId } = await aniwaffleRequest.call(this, {
		method: 'GET',
		path: `/${name}`,
		maxResponseBodyBytes: MAX_LIST_BYTES,
	});
	const list = (body as Record<string, unknown> | undefined)?.[name];
	if (!Array.isArray(list)) {
		const message = `Aniwaffle did not return a list of ${name}`;
		throw aniwaffleError.call(this, { message, status: statusCode, requestId });
	}
	return list as T[];
}

// Some workspaces also have voices of other speech providers, which no Waffle model can use.
// The list does not name the provider, but the formats give it away.
const isWaffleVoice = ({ output_formats: formats }: Voice) =>
	!formats || (formats.includes('pcm_24000') && formats.includes('pcm_48000'));

/** Built-in voices first, and those that allow commercial use at the top. */
export function toVoiceItems(voices: Voice[]): INodeListSearchItems[] {
	const usable = voices.filter(isWaffleVoice);
	const count = new Map<string, number>();
	for (const { name } of usable) count.set(name, (count.get(name) ?? 0) + 1);
	const rank = ({ id, commercial_use: use }: Voice) =>
		(id.startsWith('builtin_') ? 0 : 2) + (use === 'prohibited' ? 1 : 0);
	return usable
		.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
		.map((voice) => {
			const isAmbiguous = !voice.id.startsWith('builtin_') && count.get(voice.name)! > 1;
			const name = isAmbiguous ? `${voice.name} [${voice.id.slice(-8)}]` : voice.name;
			return {
				name: voice.commercial_use === 'prohibited' ? `${name} (non-commercial)` : name,
				value: voice.id,
			};
		});
}

function matching(items: INodeListSearchItems[], filter = ''): INodeListSearchResult {
	const wanted = filter.toLowerCase();
	return {
		results: items.filter(({ name, value }) => `${name} ${value}`.toLowerCase().includes(wanted)),
	};
}

export async function searchModels(this: ILoadOptionsFunctions, filter?: string) {
	const models = await getList.call(this, 'models');
	return matching(
		models
			.filter(({ id }) => id.startsWith('waffle:'))
			.map(({ id, name }) => ({ name, value: id })),
		filter,
	);
}

export async function searchVoices(this: ILoadOptionsFunctions, filter?: string) {
	return matching(toVoiceItems(await getList.call(this, 'voices')), filter);
}
