import type {
	ILoadOptionsFunctions,
	INodeListSearchItems,
	INodeListSearchResult,
} from 'n8n-workflow';

import { aniwaffleRequest } from './api';

interface Model {
	id: string;
	name: string;
	output_formats?: string[];
}

interface Voice extends Model {
	commercial_use?: string;
}

async function getModels(this: ILoadOptionsFunctions): Promise<Model[]> {
	const { body } = await aniwaffleRequest.call(this, { method: 'GET', path: '/models' });
	return (body as { models: Model[] }).models.filter(({ id }) => id.startsWith('waffle:'));
}

async function getVoices(this: ILoadOptionsFunctions): Promise<Voice[]> {
	const { body } = await aniwaffleRequest.call(this, { method: 'GET', path: '/voices' });
	return (body as { voices: Voice[] }).voices;
}

/** Built-in voices first, and those that allow commercial use at the top. */
export function toVoiceItems(voices: Voice[], models: Model[]): INodeListSearchItems[] {
	// Some workspaces also have voices of other speech providers, which no Waffle model can use.
	// The list does not name the provider, but the formats give it away.
	const formats = models.flatMap((model) => (model.output_formats ? [model.output_formats] : []));
	const usable = voices.filter(
		({ output_formats: own }) =>
			!own || !formats.length || formats.some((list) => list.every((f) => own.includes(f))),
	);
	const rank = ({ id, commercial_use: use }: Voice) =>
		(id.startsWith('builtin_') ? 0 : 2) + (use === 'prohibited' ? 1 : 0);
	return usable
		.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
		.map((voice) => {
			const isAmbiguous =
				!voice.id.startsWith('builtin_') &&
				usable.some(({ id, name }) => name === voice.name && id !== voice.id);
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
	const models = await getModels.call(this);
	return matching(
		models.map(({ id, name }) => ({ name, value: id })),
		filter,
	);
}

export async function searchVoices(this: ILoadOptionsFunctions, filter?: string) {
	const [voices, models] = await Promise.all([getVoices.call(this), getModels.call(this)]);
	return matching(toVoiceItems(voices, models), filter);
}
