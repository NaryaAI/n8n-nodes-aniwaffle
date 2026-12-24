import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IN8nHttpFullResponse,
} from 'n8n-workflow';
import { NodeApiError, sleep } from 'n8n-workflow';

import { CLIENT_HEADER } from './client';

const MAX_TRIES = 4;
const MAX_WAIT_SECONDS = 30;
// The answer starts when all of the audio exists. aniwaffle.com gives up on that after about two minutes, with a 524.
const TIMEOUT_MS = 5 * 60 * 1000;

const WHAT_TO_DO: Record<string, string> = {
	'401':
		'Open the Aniwaffle credential and replace the API key. Your keys are at https://aniwaffle.com/app/keys.',
	'402':
		"Shorten 'Text' or split it into several items: the Free plan accepts up to 500 characters per item. If the text is short, check your credits at https://aniwaffle.com/app/billing.",
	'429':
		'Your workspace is already generating as much speech as its plan allows. Wait for other workflows to finish, then run this node again.',
	'524':
		"This usually means that 'Text' is too long for one request. Split it into several items of up to 2,000 characters.",
};

/** Sends one request. Anything but a 2xx answer becomes a NodeApiError that carries Aniwaffle's own explanation. */
export async function aniwaffleRequest(
	this: IExecuteFunctions | ILoadOptionsFunctions,
	options: Pick<IHttpRequestOptions, 'method' | 'body' | 'encoding'> & { path: string },
	itemIndex?: number,
): Promise<IN8nHttpFullResponse> {
	const { path, ...rest } = options;
	for (let attempt = 1; ; attempt++) {
		let response: IN8nHttpFullResponse;
		try {
			response = (await this.helpers.httpRequestWithAuthentication.call(this, 'aniwaffleApi', {
				...rest,
				url: `https://aniwaffle.com/v1${path}`,
				headers: CLIENT_HEADER,
				json: true,
				timeout: TIMEOUT_MS,
				returnFullResponse: true,
				// With an audio response type, n8n could not read the JSON of an error.
				ignoreHttpStatusErrors: true,
			})) as IN8nHttpFullResponse;
		} catch (error) {
			// n8n has wrapped this error already and would return it unchanged, without the item.
			const reason = (error as Error).message.slice(0, 500);
			throw new NodeApiError(
				this.getNode(),
				{ message: reason },
				{
					message: 'Could not get an answer from Aniwaffle',
					description: `${reason} Check that n8n can open https://aniwaffle.com.`,
					itemIndex,
				},
			);
		}
		if (response.statusCode >= 200 && response.statusCode < 300) return response;

		// Aniwaffle refuses these before it generates anything, so a repeat is never billed twice.
		if (response.statusCode === 429 && attempt < MAX_TRIES) {
			const wait = Number(response.headers['retry-after']) || 2 ** attempt;
			await sleep(Math.min(wait, MAX_WAIT_SECONDS) * 1000);
			continue;
		}
		throw toNodeError.call(this, response, itemIndex);
	}
}

function toNodeError(
	this: IExecuteFunctions | ILoadOptionsFunctions,
	response: IN8nHttpFullResponse,
	itemIndex?: number,
) {
	const httpCode = String(response.statusCode);
	const { detail, code, request_id: requestId } = parse(response.body);
	const message =
		// This one comes from the proxy in front of Aniwaffle, whose own `detail` talks about origin servers.
		httpCode === '524'
			? 'Aniwaffle did not finish the audio in time'
			: typeof detail === 'string' && detail
				? detail.slice(0, 1000)
				: `Aniwaffle answered with HTTP status ${httpCode}`;
	const description = [
		WHAT_TO_DO[httpCode],
		typeof requestId === 'string' && `Request ID: ${requestId.slice(0, 100)}`,
	]
		.filter(Boolean)
		.join(' ');
	return new NodeApiError(
		this.getNode(),
		{ message, code: typeof code === 'string' ? code.slice(0, 100) : httpCode },
		{ message, description, httpCode, itemIndex },
	);
}

function parse(body: unknown): IDataObject {
	try {
		const value: unknown = Buffer.isBuffer(body) ? JSON.parse(body.toString('utf8')) : body;
		return typeof value === 'object' && value !== null ? (value as IDataObject) : {};
	} catch {
		return {};
	}
}
