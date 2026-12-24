import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes } from 'n8n-workflow';

import { aniwaffleRequest } from './api';
import { searchModels, searchVoices } from './lists';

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
				displayOptions: { show: { operation: ['generateSpeech'] } },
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
				displayOptions: { show: { operation: ['generateSpeech'] } },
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
				description: 'Every voice works with every model',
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
				displayOptions: { show: { operation: ['generateSpeech'] } },
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add option',
				default: {},
				displayOptions: { show: { operation: ['generateSpeech'] } },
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
						description: 'The type of audio file to create',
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
			try {
				const text = String(this.getNodeParameter('text', i) ?? '');
				const voice = this.getNodeParameter('voice', i, '', { extractValue: true }) as string;
				const model = this.getNodeParameter('model', i, '', { extractValue: true }) as string;
				const options = this.getNodeParameter('options', i, {}) as IDataObject;

				const { body, headers } = await aniwaffleRequest.call(
					this,
					{
						method: 'POST',
						path: '/audio/speech',
						body: { input: text, voice, model, response_format: options.outputFormat ?? 'mp3' },
						encoding: 'arraybuffer',
					},
					i,
				);

				// The response names the format that was really delivered.
				const mimeType = String(headers['content-type']).split(';')[0];
				const extension = mimeType === 'audio/mpeg' ? 'mp3' : 'wav';
				const fileName = `${(options.fileName as string) || 'speech'}.${extension}`;
				const binaryPropertyName = (options.binaryPropertyName as string) || 'data';
				returnData.push({
					json: {
						text,
						voice,
						model,
						fileName,
						durationMs: Number(headers['x-audio-duration-ms']) || null,
						requestId: headers['x-request-id'] ?? null,
					},
					binary: {
						[binaryPropertyName]: await this.helpers.prepareBinaryData(
							body as Buffer,
							fileName,
							mimeType,
						),
					},
					pairedItem: { item: i },
				});
			} catch (error) {
				if (!this.continueOnFail()) {
					// Returns the error unchanged if it is a NodeApiError already.
					throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i });
				}
				returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
			}
		}

		return [returnData];
	}
}
