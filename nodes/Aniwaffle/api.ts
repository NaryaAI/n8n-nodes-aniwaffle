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
/** For a line that Aniwaffle still works on, because the answer to an earlier try was lost. */
const MAX_UNFINISHED_MS = 5 * 60 * 1000;
const MAX_ERROR_BYTES = 64 * 1024;
// The answer starts when all of the audio exists. aniwaffle.com gives up on that after about two minutes, with a 524.
const TIMEOUT_MS = 5 * 60 * 1000;

const MAYBE_CHARGED =
	'An earlier try of this line may already have been charged. Check the history at https://aniwaffle.com/app/usage before you run the workflow again.';

/** What we say about a status or a `code`. A `message` replaces the one in the answer. */
const EXPLANATIONS = new Map<unknown, { advice: string; message?: string }>([
	[
		401,
		{
			advice:
				'Open the Aniwaffle credential and replace the API key. Your keys are at https://aniwaffle.com/app/keys.',
		},
	],
	[
		402,
		{
			advice:
				"Shorten 'Text' or split it into several items: the Free plan accepts up to 500 characters per item. If the text is short, check your credits at https://aniwaffle.com/app/billing.",
		},
	],
	[
		// From the proxy in front of Aniwaffle, whose own `detail` talks about origin servers.
		524,
		{
			message: 'Aniwaffle did not finish the audio in time',
			advice:
				"'Text' may be too long for one request. Split it into several items of up to 2,000 characters.",
		},
	],
	// Aniwaffle's own words for these ask for a "new key", which reads as if the API key were wrong.
	[
		'idempotency_in_progress',
		{
			message: 'Aniwaffle is still working on an earlier try of this line',
			advice: MAYBE_CHARGED,
		},
	],
	[
		'idempotency_conflict',
		{
			message: 'This line has changed since an earlier try in the same execution',
			advice: MAYBE_CHARGED,
		},
	],
	[
		410,
		{
			message: 'An earlier try of this line failed, or its audio is gone',
			advice: MAYBE_CHARGED,
		},
	],
]);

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
		/** Aniwaffle charges requests with the same key only once. */
		idempotencyKey?: string;
	},
	itemIndex?: number,
): Promise<IN8nHttpFullResponse & { requestId?: string }> {
	const { path, idempotencyKey, ...rest } = options;
	const fail = (failure: Failure) => aniwaffleError.call(this, failure, itemIndex);
	const signal = 'getExecutionCancelSignal' in this ? this.getExecutionCancelSignal() : undefined;

	const { apiKey } = await this.getCredentials('aniwaffleApi');
	let key: string;
	try {
		key = checkedKey(apiKey);
	} catch (error) {
		throw fail({ message: (error as Error).message });
	}

	const headers = {
		...REQUEST_DEFAULTS.headers,
		...(idempotencyKey && { 'Idempotency-Key': idempotencyKey }),
	};
	let tries = 0;
	let unfinishedUntil: number | undefined;
	for (;;) {
		if (signal?.aborted) throw fail({ message: 'The execution was cancelled' });

		let response: IN8nHttpFullResponse;
		try {
			response = (await this.helpers.httpRequestWithAuthentication.call(this, 'aniwaffleApi', {
				...REQUEST_DEFAULTS,
				...rest,
				headers,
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

		const { statusCode, headers: answered } = response;
		if (statusCode >= 200 && statusCode < 300) {
			return { ...response, requestId: clean(answered['x-request-id'], key, 100) };
		}

		const retryAfter = Math.max(0, Number(answered['retry-after'])) || undefined;
		let wait: number;
		let isWorthWaiting: boolean;
		if (statusCode === 409 && parse(response.body).code === 'idempotency_in_progress') {
			wait = Math.max(1, retryAfter ?? 2);
			unfinishedUntil ??= Date.now() + MAX_UNFINISHED_MS;
			isWorthWaiting = Date.now() + wait * 1000 < unfinishedUntil;
		} else {
			tries++;
			wait = retryAfter ?? 2 ** tries;
			isWorthWaiting = statusCode === 429 && tries < MAX_TRIES && wait <= MAX_WAIT_SECONDS;
		}
		if (isWorthWaiting) {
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
	const own = EXPLANATIONS.get(code) ?? EXPLANATIONS.get(status);
	return {
		message:
			own?.message ?? clean(detail, key, 300) ?? `Aniwaffle answered with HTTP status ${status}`,
		advice:
			status === 429
				? `Try again ${retryAfter ? `in ${retryAfter} seconds` : 'later'}.`
				: own?.advice,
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
