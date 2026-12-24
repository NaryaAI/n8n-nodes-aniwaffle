// Runs the built node (npm run build) against fake API answers.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { Aniwaffle } = require('../dist/nodes/Aniwaffle/Aniwaffle.node.js');
const { AniwaffleApi } = require('../dist/credentials/AniwaffleApi.credentials.js');
const { version } = require('../package.json');
const { toVoiceItems } = require('../dist/nodes/Aniwaffle/lists.js');

const KEY = 'awp_dummy~key';
const KOHANA = 'builtin_voice_068';
const FLASH = 'waffle:0.1-flash-preview';
const CLIENT = { 'X-Aniwaffle-Client': `n8n/${version}` };

const audio = (type = 'audio/mpeg', body = Buffer.from('sound')) => ({
	statusCode: 200,
	headers: { 'content-type': type, 'x-audio-duration-ms': '1600', 'x-request-id': 'rq_1' },
	body,
});
const refusal = (statusCode, body, headers = {}) => ({
	statusCode,
	headers,
	body: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)),
});

/** What n8n gives the node. Like n8n, it lets the credential add the key to each request. */
function n8n(answers, { apiKey = KEY, ...more } = {}) {
	const sent = [];
	const context = {
		getNode: () => ({ id: 'node', name: 'Aniwaffle', type: 'aniwaffle', typeVersion: 1, parameters: {} }),
		getCredentials: async (type) => (assert.equal(type, 'aniwaffleApi'), { apiKey }),
		helpers: {
			async httpRequestWithAuthentication(type, options) {
				assert.equal(type, 'aniwaffleApi');
				assert.equal(this, context);
				const request = await new AniwaffleApi().authenticate({ apiKey }, options);
				sent.push(request);
				const answer = answers.shift();
				if (answer instanceof Error) throw answer;
				return typeof answer === 'function' ? await answer(request) : answer;
			},
			prepareBinaryData: async (data, fileName, mimeType) => ({ data, fileName, mimeType }),
		},
		...more,
	};
	return { context, sent };
}

const IDS = { instance: 'instance', workflow: 'workflow', execution: '7', node: 'node', round: 0 };

/** Runs the node on one item for each entry of `rows`: a text, or the parameters that differ. */
async function run(rows, answers, { continueOnFail = false, signal, apiKey, ids } = {}) {
	const { instance, workflow, execution, node, round } = { ...IDS, ...ids };
	const { context, sent } = n8n(answers, {
		apiKey,
		getInstanceId: () => instance,
		getWorkflow: () => ({ id: workflow, name: 'w', active: false }),
		getExecutionId: () => execution,
		getNode: () => ({ id: node, name: 'Aniwaffle', type: 'aniwaffle', typeVersion: 1, parameters: {} }),
		getWorkflowDataProxy: () => ({ $thisRunIndex: round }),
		getInputData: () => rows.map(() => ({ json: {} })),
		getNodeParameter(name, i, fallback, { extractValue } = {}) {
			const row = typeof rows[i] === 'object' && rows[i] ? rows[i] : { text: rows[i] };
			const value = { voice: KOHANA, model: FLASH, options: {}, ...row }[name];
			if (value instanceof Error) throw value;
			const isLocator = name === 'voice' || name === 'model';
			return isLocator && !extractValue ? { __rl: true, value } : value;
		},
		continueOnFail: () => continueOnFail,
		getExecutionCancelSignal: () => signal,
	});
	let items, error;
	try {
		[items] = await new Aniwaffle().execute.call(context);
	} catch (e) {
		error = e;
	}
	return { items, error, sent };
}

/** The same failure as a thrown error and as the output item of "Continue". */
async function failure(row, answers, options) {
	const { error } = await run([row], [...answers], options);
	assert.ok(error, 'the node did not fail');
	const { items } = await run([row], [...answers], { ...options, continueOnFail: true });
	assert.deepEqual(Object.keys(items[0].json), ['error'], 'n8n takes other keys for a success');
	const { message, description, ...facts } = items[0].json.error;
	assert.deepEqual([error.message, error.description ?? undefined], [message, description]);
	assert.deepEqual({ ...error.context.data }, facts);
	return { error, ...items[0].json.error };
}

const search = async (method, answers, filter) => {
	const { context, sent } = n8n(answers);
	const list = new Aniwaffle().methods.listSearch[method].call(context, filter);
	return { results: (await list).results, sent };
};
/** Waits take no real time but move the clock. `action` gets a function that moves it too. */
const noDelay = async (action) => {
	const { setTimeout } = globalThis;
	const { now } = Date;
	const delays = [];
	let clock = now();
	Date.now = () => clock;
	globalThis.setTimeout = (callback, ms) => {
		delays.push(ms);
		return setTimeout(() => ((clock += ms), callback()), 0);
	};
	try {
		await action((ms) => (clock += ms));
	} finally {
		globalThis.setTimeout = setTimeout;
		Date.now = now;
	}
	return delays;
};

test('sends one request per item, in order, with the values of that item', async () => {
	const rows = [
		{ text: '[laughing] <happy>a</happy>', voice: 'builtin_voice_067' },
		{ text: 'b', model: 'waffle:0.1-preview', options: { outputFormat: 'wav' } },
		2026,
	];
	const steps = [];
	const answer = (name) => async () => {
		steps.push(`start ${name}`);
		await new Promise((resolve) => setTimeout(resolve, 5));
		steps.push(`end ${name}`);
		return audio();
	};
	const { items, sent } = await run(rows, ['a', 'b', 'c'].map(answer));
	assert.deepEqual(sent.map(({ body }) => body), [
		{ input: '[laughing] <happy>a</happy>', voice: 'builtin_voice_067', model: FLASH, response_format: 'mp3' },
		{ input: 'b', voice: KOHANA, model: 'waffle:0.1-preview', response_format: 'wav' },
		{ input: '2026', voice: KOHANA, model: FLASH, response_format: 'mp3' },
	]);
	assert.deepEqual(steps, ['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
	assert.deepEqual(items.map(({ pairedItem }) => pairedItem.item), [0, 1, 2]);
	assert.deepEqual(items[0].json, {
		text: '[laughing] <happy>a</happy>',
		voice: 'builtin_voice_067',
		model: FLASH,
		fileName: 'speech.mp3',
		durationMs: 1600,
		requestId: 'rq_1',
	});
	assert.deepEqual(items[0].binary.data, {
		data: Buffer.from('sound'),
		fileName: 'speech.mp3',
		mimeType: 'audio/mpeg',
	});
});

test('all four requests go to Aniwaffle only, with the key, the client name and limits', async () => {
	const { sent: speech } = await run(['a'], [audio()]);
	const { sent: voices } = await search('searchVoices', [{ statusCode: 200, headers: {}, body: { voices: [] } }]);
	const { sent: models } = await search('searchModels', [{ statusCode: 200, headers: {}, body: { models: [] } }]);
	const { baseURL, url, ...test } = new AniwaffleApi().test.request;
	const probe = await new AniwaffleApi().authenticate({ apiKey: KEY }, { ...test, url: baseURL + url });

	const seen = [...speech, ...voices, ...models, probe];
	assert.deepEqual(seen.map(({ method = 'GET', url }) => `${method} ${url}`), [
		'POST https://aniwaffle.com/v1/audio/speech',
		'GET https://aniwaffle.com/v1/voices',
		'GET https://aniwaffle.com/v1/models',
		'GET https://aniwaffle.com/v1/voices',
	]);
	for (const { headers, disableFollowRedirect } of seen) {
		const { 'Idempotency-Key': lineKey, ...others } = headers;
		assert.deepEqual(others, { ...CLIENT, Authorization: `Bearer ${KEY}` });
		assert.equal(!!lineKey, headers === speech[0].headers, 'only speech has a line key');
		assert.equal(disableFollowRedirect, true);
	}
	for (const { timeout } of [...speech, ...voices, ...models]) assert.equal(timeout, 300_000);
	const MIB = 1024 * 1024;
	assert.deepEqual(seen.map((request) => request.maxResponseBodyBytes / MIB), [128, 4, 4, 4]);
	assert.match(CLIENT['X-Aniwaffle-Client'], /^([a-z][a-z0-9-]{0,31})\/([0-9A-Za-z][0-9A-Za-z.+-]{0,39})$/);
	assert.deepEqual(new AniwaffleApi().test.request.headers, CLIENT, 'the key stays out of shared options');
});

test('refuses a key that cannot be a header, with a fixed text and without a request', async () => {
	for (const apiKey of ['', '  ', 'awp_a b', 'awp_a\nb', 'awp_\u00e9', 'awp_鍵', undefined]) {
		const { message } = await failure('a', [], { apiKey: apiKey ?? null });
		assert.match(message, /^The API key is empty, or has a space/);
		const save = new AniwaffleApi().authenticate({ apiKey }, { url: 'https://aniwaffle.com' });
		await assert.rejects(save, { message });
	}
	const { sent } = await run(['a'], [audio()], { apiKey: ` ${KEY}\n` });
	assert.equal(sent[0].headers.Authorization, `Bearer ${KEY}`);
});

test('sends and returns the prepared text', async () => {
	const { items, sent } = await run(['<think>plan</think>Press [Enter]'], [audio()]);
	assert.equal(sent[0].body.input, 'Press \\[Enter]');
	assert.equal(items[0].json.text, 'Press \\[Enter]');
});

test('refuses bad input before a request', async () => {
	const refuse = async (row) => (await failure(row, [])).message;
	for (const text of ['', ' \n', null, undefined, '<think>only a plan']) {
		assert.equal(await refuse({ text }), 'There is nothing to speak');
	}
	assert.match(await refuse('a'.repeat(20_001)), /longer than 20,000/);
	assert.match(await refuse('['.repeat(10_001)), /longer than 20,000/);
	assert.equal((await run(['a'.repeat(20_000)], [audio()])).sent.length, 1);
	for (const model of ['', 'flash', 'waffle:', ' waffle:0.1-preview', undefined]) {
		assert.equal(await refuse({ text: 'a', model }), 'This is not the ID of a Waffle model');
	}
});

test('shows status, code, detail and request ID of a refusal, thrown or continued', async () => {
	const answer = refusal(401, { code: 'unauthorized', detail: 'Invalid API key or token.', request_id: 'rq_2' });
	const { error, ...shown } = await failure('a', [answer]);
	assert.deepEqual(shown, {
		message: 'Invalid API key or token.',
		description:
			'Open the Aniwaffle credential and replace the API key. Your keys are at https://aniwaffle.com/app/keys. HTTP status: 401. Code: unauthorized. Request ID: rq_2',
		status: 401,
		code: 'unauthorized',
		requestId: 'rq_2',
	});
	assert.equal(error.httpCode, '401');
	assert.equal((await run(['a', 'b'], [audio(), answer])).error.context.itemIndex, 1);

	const credit = await failure('a', [refusal(402, { detail: 'No credit.' })]);
	assert.match(credit.description, /^Shorten 'Text' .* 500 characters .* HTTP status: 402\.$/);
});

test('keeps the key, control characters and raw bodies out of errors', async () => {
	const everything = (value) => JSON.stringify([value, value.cause, value.errorResponse, value.messages]);
	const reflected = {
		detail: `voice \u0000"${KEY}"\r\n\u001b[31mnot found ${'x'.repeat(400)}`,
		code: `bad ${KEY}`,
		request_id: `rq_${KEY}\n`,
		internal: 'secret-field',
	};
	const { error, message, code, requestId } = await failure('a', [refusal(400, reflected)]);
	assert.match(message, /^voice  ?"\[API key\]" \[31mnot found x+$/);
	assert.equal(message.length, 300);
	assert.deepEqual([code, requestId], ['bad [API key]', 'rq_[API key]']);
	// The key is taken out before the cut, so that no part of it is left at the end.
	const late = await failure('a', [refusal(400, { detail: 'x'.repeat(295) + KEY })]);
	assert.equal(late.message, `${'x'.repeat(295)}[API `);

	const html = await failure('a', [refusal(502, '<html>secret-field'.repeat(9))]);
	assert.equal(html.message, 'Aniwaffle answered with HTTP status 502');
	const large = await failure('a', [refusal(500, { detail: 'secret-field', pad: 'x'.repeat(65_536) })]);
	assert.equal(large.message, 'Aniwaffle answered with HTTP status 500');
	const redirect = await failure('a', [refusal(307, '', { location: 'https://secret-field.example' })]);
	assert.equal(redirect.message, 'Aniwaffle answered with HTTP status 307');

	const offline = Object.assign(new Error(`connect failed Bearer ${KEY}`), { code: 'ENOTFOUND' });
	const lost = await failure('a', [offline]);
	assert.equal(lost.message, 'Could not get an answer from Aniwaffle');
	assert.equal(lost.code, 'ENOTFOUND');
	for (const e of [error, late.error, html.error, large.error, redirect.error, lost.error]) {
		assert.ok(!everything(e).includes(KEY) && !everything(e).includes('secret-field'));
	}
});

test('finds the reason in the error n8n wraps around a lost connection', async () => {
	const { NodeApiError } = require('n8n-workflow');
	const wrapped = (code) =>
		new NodeApiError({ name: 'Aniwaffle' }, Object.assign(new Error('failed'), { code }));
	const lost = await failure('a', [wrapped('ECONNRESET')]);
	assert.deepEqual([lost.message, lost.code], ['Could not get an answer from Aniwaffle', 'ECONNRESET']);
	const large = await failure('a', [wrapped('ERR_RESPONSE_TOO_LARGE')]);
	assert.equal(large.message, 'The answer from Aniwaffle is too large');
	assert.match(large.description, /MP3/);
	assert.equal((await failure('a', [wrapped(`x ${KEY}`)])).code, undefined);
});

test('continue on fail keeps the good items in place', async () => {
	const answers = [audio(), refusal(400, { detail: 'No.' }), audio()];
	const rows = ['a', 'b', '', { text: new Error('Bad expression') }, 'c'];
	const { items, sent } = await run(rows, answers, { continueOnFail: true });
	assert.deepEqual(sent.map(({ body }) => body.input), ['a', 'b', 'c']);
	assert.deepEqual(items.map(({ pairedItem }) => pairedItem.item), [0, 1, 2, 3, 4]);
	assert.deepEqual(items.map(({ binary, json }) => (binary ? 'audio' : json.error.message)), [
		'audio',
		'No.',
		'There is nothing to speak',
		'Bad expression',
		'audio',
	]);
});

test('explains a request that was cut off because it took too long', async () => {
	const answer = refusal(524, { title: 'Error 524', detail: 'The origin web server did not return a complete response.' });
	const { message, description } = await failure('a', [answer]);
	assert.equal(message, 'Aniwaffle did not finish the audio in time');
	assert.match(description, /up to 2,000 characters/);
});

const busy = (retryAfter, detail = 'Speech generation is busy.') =>
	refusal(429, { code: 'rate_limited', detail }, retryAfter ? { 'retry-after': retryAfter } : {});

test('waits as long as Aniwaffle asks, up to a minute, and tries four times', async () => {
	let result;
	const delays = await noDelay(async () => {
		result = await run(['a'], [busy('60'), busy('1'), busy(), audio()]);
	});
	assert.deepEqual(delays, [60_000, 1_000, 8_000]);
	assert.equal(result.items.length, 1);

	await noDelay(async () => {
		result = await run(['a'], Array.from({ length: 5 }, () => busy('5')));
	});
	assert.equal(result.sent.length, 4);
	assert.equal(result.error.message, 'Speech generation is busy.');

	const { error, sent } = await run(['a'], [busy('61'), audio()]);
	assert.equal(sent.length, 1);
	assert.equal(error.description, 'Try again in 61 seconds. HTTP status: 429. Code: rate_limited.');
});

const lineKeys = ({ sent }) => sent.map(({ headers }) => headers['Idempotency-Key']);
const receipt = (status, code, headers) =>
	refusal(status, { code, detail: 'Use a new key.', request_id: 'rq_4' }, headers);
const running = (retryAfter) => receipt(409, 'idempotency_in_progress', retryAfter && { 'retry-after': retryAfter });

test('a line has one key for all of its tries, and no other line has it', async () => {
	const first = lineKeys(await run(['same', 'same'], [audio(), new Error('cut')]));
	assert.match(first[0], /^[0-9a-f]{64}$/);
	assert.notEqual(first[0], first[1]);
	// n8n runs the whole node again. Another text keeps the key, so that Aniwaffle can refuse it.
	assert.deepEqual(lineKeys(await run(['same', 'other'], [audio(), audio()])), first);

	const others = await Promise.all(
		Object.keys(IDS).map((id) => run(['same', 'same'], [audio(), audio()], { ids: { [id]: 'x' } })),
	);
	const all = [...first, ...others.flatMap(lineKeys)];
	assert.equal(new Set(all).size, 12, 'instance, workflow, execution, node and loop round count');

	await noDelay(async () => {
		const { sent } = await run(['same'], [busy('1'), running('2'), busy(), audio()]);
		assert.deepEqual(lineKeys({ sent }), Array(4).fill(first[0]));
	});
});

test('waits up to five minutes for a line that Aniwaffle still works on', async () => {
	let result;
	let delays = await noDelay(async () => {
		// These waits do not use up the tries of a busy server.
		const answers = [running('2'), running(), running('0'), running('-5'), running('0.1'), running('90')];
		result = await run(['a'], [...answers, busy(), busy(), busy(), audio()]);
	});
	assert.deepEqual(delays, [2_000, 2_000, 2_000, 2_000, 1_000, 90_000, 2_000, 4_000, 8_000]);
	assert.equal(result.items.length, 1);

	// From the first of these answers on, with the time of the requests and of other waits.
	delays = await noDelay(async (pass) => {
		result = await run(['a'], Array.from({ length: 200 }, () => () => (pass(1_000), running('2'))));
	});
	assert.equal(delays.length, 100);
	assert.equal(result.sent.length, 101);
	delays = await noDelay(async () => {
		result = await run(['a'], [running('60'), busy('60'), busy('60'), busy('60'), running('60'), audio()]);
	});
	assert.deepEqual(delays, Array(4).fill(60_000));
	assert.equal((await run(['a'], [running('300'), audio()])).sent.length, 1);
	assert.equal(result.error.message, 'Aniwaffle is still working on an earlier try of this line');
	assert.match(result.error.description, /^An earlier try of this line may already have been charged\./);
});

test('stops when an earlier try cannot be repeated, and says that it may be charged', async () => {
	const answers = {
		'This line has changed since an earlier try in the same execution': receipt(409, 'idempotency_conflict', { 'retry-after': '1' }),
		'An earlier try of this line failed, or its audio is gone': receipt(410, 'idempotency_result_unavailable'),
	};
	for (const [message, answer] of Object.entries(answers)) {
		const shown = await failure('a', [answer]);
		assert.equal(shown.message, message);
		assert.match(shown.description, /^An earlier try of this line may already have been charged\. .*app\/usage/);
		assert.deepEqual([shown.status, shown.requestId], [answer.statusCode, 'rq_4']);
		assert.equal((await run(['a'], [answer, audio()])).sent.length, 1);
	}
	const unknown = await failure('a', [receipt(410, 'something_new')]);
	assert.equal(unknown.message, 'An earlier try of this line failed, or its audio is gone');
	assert.match(unknown.description, /^An earlier try of this line may already have been charged\./);
	assert.equal((await run(['a'], [receipt(503, 'idempotency_in_progress'), audio()])).sent.length, 1);
});

test('starts with Kohana and Flash', () => {
	const { properties } = new Aniwaffle().description;
	const start = Object.fromEntries(properties.map(({ name, default: value }) => [name, value]));
	assert.deepEqual([start.voice.value, start.voice.cachedResultName], [KOHANA, 'Kohana']);
	assert.equal(start.model.value, FLASH);
});

test('takes the client version from the manifest', () => {
	const folder = mkdtempSync(join(tmpdir(), 'aniwaffle-'));
	try {
		cpSync(join(import.meta.dirname, '../dist'), folder, { recursive: true });
		writeFileSync(join(folder, 'package.json'), '{ "version": "9.8.7" }');
		const { REQUEST_DEFAULTS } = require(join(folder, 'nodes/Aniwaffle/client.js'));
		assert.equal(REQUEST_DEFAULTS.headers['X-Aniwaffle-Client'], 'n8n/9.8.7');
	} finally {
		rmSync(folder, { recursive: true });
	}
});

test('repeats no other failure', async () => {
	for (const answer of [refusal(500, {}), refusal(503, {}, { 'retry-after': '1' }), new Error('cut')]) {
		assert.equal((await run(['a'], [answer, audio()])).sent.length, 1);
	}
});

test('a cancel stops the wait, the request and the other items, also with continue on fail', async () => {
	const cancel = async (answer) => {
		const abort = new AbortController();
		const start = Date.now();
		const { error, items, sent } = await run(['a', 'b'], [answer(abort), audio(), audio()], {
			signal: abort.signal,
			continueOnFail: true,
		});
		assert.ok(Date.now() - start < 5_000);
		assert.equal(items, undefined);
		assert.equal(sent.length, 1);
		assert.equal(sent[0].abortSignal, abort.signal);
		assert.equal(error.message, 'The execution was cancelled');
	};
	const soon = (abort) => setTimeout(() => abort.abort(), 10);
	await cancel((abort) => () => (soon(abort), busy('30')));
	await cancel((abort) => () => (soon(abort), running('30')));
	await cancel((abort) => ({ abortSignal }) => {
		soon(abort);
		return new Promise((_, reject) => abortSignal.addEventListener('abort', () => reject(new Error('canceled'))));
	});

	const abort = new AbortController();
	const last = () => (abort.abort(), audio());
	const { error, sent } = await run(['a', 'b'], [last, audio()], { signal: abort.signal, continueOnFail: true });
	assert.equal(sent.length, 1);
	assert.equal(error.message, 'The execution was cancelled');
});

test('names the file after the audio that arrived, and takes nothing else for audio', async () => {
	const options = { outputFormat: 'mp3', fileName: 'line', binaryPropertyName: 'voice' };
	for (const type of ['audio/wav', 'Audio/X-WAV; rate=48000']) {
		const { items } = await run([{ text: 'a', options }], [audio(type)]);
		const { fileName, mimeType } = items[0].binary.voice;
		assert.deepEqual([fileName, mimeType], ['line.wav', 'audio/wav']);
		assert.equal(items[0].json.fileName, 'line.wav');
	}
	const bad = [audio('text/html'), audio('application/json'), audio('constructor'), audio('audio/mpeg', Buffer.alloc(0))];
	for (const answer of bad) {
		const { message, status, requestId } = await failure('a', [answer]);
		assert.deepEqual([message, status, requestId], ['Aniwaffle did not return an audio file', 200, 'rq_1']);
	}
});

test('lists built-in voices first and leaves out voices no Waffle model can use', () => {
	const formats = ['pcm_24000', 'pcm_48000'];
	const voices = [
		{ id: 'other', name: 'Alexandra', output_formats: ['opus_48000_64', 'pcm_24000'] },
		{ id: 'other-2', name: 'Brian', output_formats: ['pcm_48000'] },
		{ id: 'own-voice-00000001', name: 'Nagi', output_formats: formats },
		{ id: 'own-voice-00000002', name: 'Yuki' },
		{ id: 'builtin_voice_062', name: 'Nagi', output_formats: formats, commercial_use: 'prohibited' },
		{ id: KOHANA, name: 'Kohana', output_formats: ['pcm_44100', ...formats], commercial_use: 'allowed' },
	];
	assert.deepEqual(toVoiceItems(voices), [
		{ name: 'Kohana', value: KOHANA },
		{ name: 'Nagi (non-commercial)', value: 'builtin_voice_062' },
		{ name: 'Nagi [00000001]', value: 'own-voice-00000001' },
		{ name: 'Yuki', value: 'own-voice-00000002' },
	]);
});

test('searches the lists with one request each', async () => {
	const list = (body) => ({ statusCode: 200, headers: { 'x-request-id': 'rq_3' }, body });
	const voices = [{ id: KOHANA, name: 'Kohana' }, { id: 'builtin_voice_067', name: 'Miharu' }];
	const found = await search('searchVoices', [list({ voices })], 'koh');
	assert.deepEqual(found.results, [{ name: 'Kohana', value: KOHANA }]);
	assert.equal(found.sent.length, 1);

	const models = [{ id: FLASH, name: 'Flash' }, { id: 'other:x', name: 'Other' }];
	assert.deepEqual((await search('searchModels', [list({ models })])).results, [{ name: 'Flash', value: FLASH }]);

	for (const body of ['<html>', undefined, { voices: 'none' }]) {
		await assert.rejects(search('searchVoices', [list(body)]), {
			message: 'Aniwaffle did not return a list of voices',
		});
	}
	const denied = { statusCode: 401, headers: {}, body: { detail: 'Invalid API key or token.' } };
	await assert.rejects(search('searchVoices', [denied]), { message: 'Invalid API key or token.' });
});
