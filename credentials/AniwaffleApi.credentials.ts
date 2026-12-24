import type {
	Icon,
	ICredentialDataDecryptedObject,
	ICredentialTestRequest,
	ICredentialType,
	IHttpRequestOptions,
	INodeProperties,
} from 'n8n-workflow';

import { checkedKey, MAX_LIST_BYTES, REQUEST_DEFAULTS } from '../nodes/Aniwaffle/client';

export class AniwaffleApi implements ICredentialType {
	name = 'aniwaffleApi';

	displayName = 'Aniwaffle API';

	icon: Icon = { light: 'file:../icons/aniwaffle.svg', dark: 'file:../icons/aniwaffle.dark.svg' };

	documentationUrl = 'https://github.com/NaryaAI/n8n-nodes-aniwaffle#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description:
				'Create a key in <a href="https://aniwaffle.com/app/keys" target="_blank">Aniwaffle Studio</a>',
		},
	];

	// A function, because a generic definition cannot check the key before it goes into a header.
	async authenticate(
		{ apiKey }: ICredentialDataDecryptedObject,
		request: IHttpRequestOptions,
	): Promise<IHttpRequestOptions> {
		const Authorization = `Bearer ${checkedKey(apiKey)}`;
		return { ...request, headers: { ...request.headers, Authorization } };
	}

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://aniwaffle.com/v1',
			url: '/voices',
			maxResponseBodyBytes: MAX_LIST_BYTES,
			...REQUEST_DEFAULTS,
		},
	};
}
