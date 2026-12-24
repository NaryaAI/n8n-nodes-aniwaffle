import { createHash } from 'node:crypto';

import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes } from 'n8n-workflow';

import { aniwaffleError, aniwaffleRequest, toErrorItem } from './api';
import { MAX_AUDIO_BYTES } from './client';
import { searchModels, searchVoices } from './lists';
import { toSpeech } from './text';

const MAX_CHARACTERS = 20_000;

/** What `/v1/audio/speech` returns. A request for MP3 can be answered with WAV. */
const AUDIO_FILES = new Map([
	['audio/mpeg', { mimeType: 'audio/mpeg', extension: 'mp3' }],
	['audio/wav', { mimeType: 'audio/wav', extension: 'wav' }],
	['audio/x-wav', { mimeType: 'audio/wav', extension: 'wav' }],
]);

/**
 * The same for every try of a line, also when n8n runs the node again after a failure, so that a lost
 * answer is charged once. Another one for each item, loop round and execution. The text is left out: if
 * it changes between two tries, Aniwaffle refuses the line instead of charging it again.
 */
function idempotencyKey(this: IExecuteFunctions, item: number): string {
	const line = [
		'n8n-nodes-aniwaffle',
		this.getInstanceId(),
		this.getWorkflow().id,
		this.getExecutionId(),
		this.getNode().id,
		this.getWorkflowDataProxy(item).$thisRunIndex,
		item,
	];
	return createHash('sha256').update(JSON.stringify(line)).digest('hex');
}

export class Aniwaffle implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Aniwaffle',
		name: 'aniwaffle',
		icon: { light: 'file:../../icons/aniwaffle.svg', dark: 'file:../../icons/aniwaffle.dark.svg' },
		group: ['transform'],
		version: [1],
		subtitle: '={{ $parameter["voice"]["cachedResultName"] || $parameter["voice"]["value"] }}',
		description: 'Generate anime-style character speech from text',
		defaults: {
			name: 'Aniwaffle',
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		// An AI Agent drops the files its tools return, and later nodes cannot reach them (n8n 3.7.6).
		// As a tool, this node would use credits for audio that nobody can hear.
		usableAsTool: undefined,
		credentials: [{ name: 'aniwaffleApi', required: true }],
		properties: [
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Generate Speech',
						value: 'generateSpeech',
						action: 'Generate speech',
						description: 'Turn text into an audio file spoken by a character',
					},
				],
				default: 'generateSpeech',
			},
			{
				displayName: 'Text',
				name: 'text',
				type: 'string',
				typeOptions: { rows: 4 },
				required: true,
				default: '',
				placeholder: 'e.g. <happy>Welcome back!</happy>',
				description:
					'The words to speak: up to 500 characters on the Free plan. On paid plans, keep each item to about 2,000. <a href="https://aniwaffle.com/docs/emotion-tags" target="_blank">Tags</a> direct the performance.',
			},
			{
				displayName: 'Voice',
				name: 'voice',
				type: 'resourceLocator',
				required: true,
				default: {
					mode: 'list',
					value: 'builtin_voice_068',
					cachedResultName: 'Kohana',
				},
				description:
					'The character who speaks. Your own voices are listed after the built-in ones.',
				modes: [
					{
						displayName: 'From List',
						name: 'list',
						type: 'list',
						typeOptions: { searchListMethod: 'searchVoices', searchable: true },
					},
					{
						displayName: 'By ID',
						name: 'id',
						type: 'string',
						placeholder: 'e.g. builtin_voice_068',
					},
				],
			},
			{
				displayName: 'Model',
				name: 'model',
				type: 'resourceLocator',
				required: true,
				default: {
					mode: 'list',
					value: 'waffle:0.1-flash-preview',
					cachedResultName: 'Waffle Mono 0.1 Flash Preview',
				},
				description:
					'Every voice in the list works with every model. Your plan decides which models you can use.',
				modes: [
					{
						displayName: 'From List',
						name: 'list',
						type: 'list',
						typeOptions: { searchListMethod: 'searchModels', searchable: true },
					},
					{
						displayName: 'By ID',
						name: 'id',
						type: 'string',
						placeholder: 'e.g. waffle:0.1-preview',
					},
				],
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add option',
				default: {},
				options: [
					{
						displayName: 'File Name',
						name: 'fileName',
						type: 'string',
						default: 'speech',
						placeholder: 'e.g. welcome',
						description: 'Name of the audio file, without the extension',
					},
					{
						displayName: 'Output Format',
						name: 'outputFormat',
						type: 'options',
						options: [
							{ name: 'MP3', value: 'mp3' },
							{ name: 'WAV', value: 'wav' },
						],
						default: 'mp3',
						description: 'The type of audio file to ask for. MP3 can arrive as WAV.',
					},
					{
						displayName: 'Put Output File in Field',
						name: 'binaryPropertyName',
						type: 'string',
						default: 'data',
						hint: 'The name of the output binary field to put the file in',
					},
				],
			},
		],
	};

	methods = { listSearch: { searchModels, searchVoices } };

	// Programmatic, not declarative: a declarative node sends all items at once, which exceeds the
	// number of requests a workspace may run in parallel, and cannot read the JSON of a failed audio request.
	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < this.getInputData().length; i++) {
			const fail = (message: string, advice: string) =>
				aniwaffleError.call(this, { message, advice }, i);
			try {
				const text = toSpeech(String(this.getNodeParameter('text', i) ?? ''));
				const voice = this.getNodeParameter('voice', i, '', { extractValue: true }) as string;
				const model = this.getNodeParameter('model', i, '', { extractValue: true }) as string;
				const options = this.getNodeParameter('options', i, {}) as IDataObject;

				if (!text) {
					throw fail(
						'There is nothing to speak',
						"'Text' is empty, or holds only an AI's thinking.",
					);
				}
				if (text.length > MAX_CHARACTERS) {
					throw fail(
						"'Text' is longer than 20,000 characters",
						'Split it into several items of up to 2,000 characters.',
					);
				}
				// Aniwaffle speaks with the default model of the workspace if it does not know the ID.
				if (!/^waffle:\S+$/.test(model)) {
					throw fail(
						'This is not the ID of a Waffle model',
						"Choose a model from the list, or enter an ID that starts with 'waffle:'.",
					);
				}

				const { body, headers, statusCode, requestId } = await aniwaffleRequest.call(
					this,
					{
						method: 'POST',
						path: '/audio/speech',
						idempotencyKey: idempotencyKey.call(this, i),
						body: { input: text, voice, model, response_format: options.outputFormat ?? 'mp3' },
						encoding: 'arraybuffer',
						maxResponseBodyBytes: MAX_AUDIO_BYTES,
					},
					i,
				);

				const contentType = String(headers['content-type']).split(';')[0].trim().toLowerCase();
				const file = AUDIO_FILES.get(contentType);
				if (!file || !Buffer.isBuffer(body) || !body.length) {
					const message = 'Aniwaffle did not return an audio file';
					throw aniwaffleError.call(this, { message, status: statusCode, requestId }, i);
				}

				const fileName = `${(options.fileName as string) || 'speech'}.${file.extension}`;
				const binaryPropertyName = (options.binaryPropertyName as string) || 'data';
				returnData.push({
					json: {
						text,
						voice,
						model,
						fileName,
						durationMs: Number(headers['x-audio-duration-ms']) || null,
						requestId: requestId ?? null,
					},
					binary: {
						[binaryPropertyName]: await this.helpers.prepareBinaryData(
							body,
							fileName,
							file.mimeType,
						),
					},
					pairedItem: { item: i },
				});
			} catch (error) {
				// After a cancel, going on would speak and bill the other items.
				if (!this.continueOnFail() || this.getExecutionCancelSignal()?.aborted) {
					// Returns the error unchanged if it is a NodeApiError already.
					throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i });
				}
				returnData.push(toErrorItem(error as Error, i));
			}
		}

		return [returnData];
	}
}
