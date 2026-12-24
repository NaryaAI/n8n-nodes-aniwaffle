import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

import { CLIENT_HEADER } from '../nodes/Aniwaffle/client';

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

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://aniwaffle.com/v1',
			url: '/voices',
			headers: CLIENT_HEADER,
		},
	};
}
