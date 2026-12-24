import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IN8nHttpFullResponse,
	INodeExecutionData,
} from 'n8n-workflow';
import { NodeApiError, sleep } from 'n8n-workflow';

import { checkedKey, REQUEST_DEFAULTS } from './client';

type Context = IExecuteFunctions | ILoadOptionsFunctions;

const MAX_TRIES = 4;
const MAX_WAIT_SECONDS = 60;
const MAX_ERROR_BYTES = 64 * 1024;
// The answer starts when all of the audio exists. aniwaffle.com gives up on that after about two minutes, with a 524.
const TIMEOUT_MS = 5 * 60 * 1000;

const ADVICE: Record<string, string> = {
	'401':
		'Open the Aniwaffle credential and replace the API key. Your keys are at https://aniwaffle.com/app/keys.',
	'402':
		"Shorten 'Text' or split it into several items: the Free plan accepts up to 500 characters per item. If the text is short, check your credits at https://aniwaffle.com/app/billing.",
	'524':
		"'Text' may be too long for one request. Split it into several items of up to 2,000 characters.",
};

interface Failure {
	message: string;
	advice?: string;
	status?: number;
	code?: string;
	requestId?: string;
}

/** The one place that builds an error of this node. It holds nothing but the given fields. */
export function aniwaffleError(
	this: Context,
	{ message, advice, ...facts }: Failure,
	itemIndex?: number,
): NodeApiError {
	const { status, code, requestId } = facts;
	const description = [
		advice,
		status && `HTTP status: ${status}.`,
		code && `Code: ${code}.`,
		requestId && `Request ID: ${requestId}`,
	]
		.filter(Boolean)
		.join(' ');
	const error = new NodeApiError(
		this.getNode(),
		{ message },
		{ message, description, httpCode: status ? String(status) : undefined, itemIndex },
	);
	error.context.data = { ...facts };
	return error;
}

/**
 * The output item of a failed input item, with the same fields as the thrown error. They all go into
 * `error`: n8n takes an item with other keys next to it for a success.
 */
export function toErrorItem(error: Error, item: number): INodeExecutionData {
	const { message, description, context } = error as NodeApiError;
	return {
		json: {
			error: {
				message,
				...(description ? { description } : {}),
				...(context?.data as IDataObject | undefined),
			},
		},
		pairedItem: { item },
	};
}

/** Sends one request. Anything but a 2xx answer becomes an error that carries Aniwaffle's own explanation. */
export async function aniwaffleRequest(
	this: Context,
	options: Pick<IHttpRequestOptions, 'method' | 'body' | 'encoding' | 'maxResponseBodyBytes'> & {
		path: string;
	},
	itemIndex?: number,
): Promise<IN8nHttpFullResponse & { requestId?: string }> {
	const { path, ...rest } = options;
	const fail = (failure: Failure) => aniwaffleError.call(this, failure, itemIndex);
	const signal = 'getExecutionCancelSignal' in this ? this.getExecutionCancelSignal() : undefined;

	const { apiKey } = await this.getCredentials('aniwaffleApi');
	let key: string;
	try {
		key = checkedKey(apiKey);
	} catch (error) {
		throw fail({ message: (error as Error).message });
	}

	for (let attempt = 1; ; attempt++) {
		if (signal?.aborted) throw fail({ message: 'The execution was cancelled' });

		let response: IN8nHttpFullResponse;
		try {
			response = (await this.helpers.httpRequestWithAuthentication.call(this, 'aniwaffleApi', {
				...REQUEST_DEFAULTS,
				...rest,
				url: `https://aniwaffle.com/v1${path}`,
				json: true,
				timeout: TIMEOUT_MS,
				abortSignal: signal,
				returnFullResponse: true,
				// With an audio response type, n8n could not read the JSON of an error.
				ignoreHttpStatusErrors: true,
			})) as IN8nHttpFullResponse;
		} catch (error) {
			// The next round reports the cancel.
			if (signal?.aborted) continue;
			throw fail(noAnswer(error as Error));
		}

		const { statusCode, headers } = response;
		if (statusCode >= 200 && statusCode < 300) {
			return { ...response, requestId: clean(headers['x-request-id'], key, 100) };
		}

		const retryAfter = Number(headers['retry-after']) || undefined;
		const wait = retryAfter ?? 2 ** attempt;
		// Aniwaffle refuses these before it generates anything, so a repeat is never billed twice.
		if (statusCode === 429 && attempt < MAX_TRIES && wait <= MAX_WAIT_SECONDS) {
			// A cancelled wait rejects, and the next round reports it.
			await sleep(wait * 1000, signal).catch(() => undefined);
			continue;
		}
		throw fail(refusal(response, key, retryAfter));
	}
}

function refusal(
	{ statusCode: status, body }: IN8nHttpFullResponse,
	key: string,
	retryAfter?: number,
): Failure {
	const { detail, code, request_id: requestId } = parse(body);
	return {
		message:
			// This one comes from the proxy in front of Aniwaffle, whose own `detail` talks about origin servers.
			(status === 524 && 'Aniwaffle did not finish the audio in time') ||
			clean(detail, key, 300) ||
			`Aniwaffle answered with HTTP status ${status}`,
		advice:
			status === 429
				? `Try again ${retryAfter ? `in ${retryAfter} seconds` : 'later'}.`
				: ADVICE[status],
		status,
		code: clean(code, key, 100),
		requestId: clean(requestId, key, 100),
	};
}

/** Only the kind of the failure is shown: the message of an HTTP library can hold parts of the request. */
function noAnswer(error: Error): Failure {
	const { code } = (error.cause ?? error) as { code?: unknown };
	if (code === 'ERR_RESPONSE_TOO_LARGE') {
		return {
			message: 'The answer from Aniwaffle is too large',
			advice: "Choose MP3 as the output format, or split 'Text' into several items.",
			code,
		};
	}
	return {
		message: 'Could not get an answer from Aniwaffle',
		advice: 'Check that n8n can open https://aniwaffle.com.',
		code: typeof code === 'string' && /^[A-Z][A-Z0-9_]{2,40}$/.test(code) ? code : undefined,
	};
}

/** Text of the server without the key and control characters, cut to `length`. */
function clean(value: unknown, key: string, length: number): string | undefined {
	if (typeof value !== 'string') return undefined;
	const text = value
		.split(key)
		.join('[API key]')
		.replace(/\p{Cc}+/gu, ' ');
	return text.trim().slice(0, length) || undefined;
}

function parse(body: unknown): IDataObject {
	try {
		if (Buffer.isBuffer(body) && body.length > MAX_ERROR_BYTES) return {};
		const value: unknown = Buffer.isBuffer(body) ? JSON.parse(body.toString('utf8')) : body;
		return typeof value === 'object' && value !== null ? (value as IDataObject) : {};
	} catch {
		return {};
	}
}
