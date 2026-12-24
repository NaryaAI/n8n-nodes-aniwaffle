// Runs the built node (npm run build) against fake API answers.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { Aniwaffle } = require('../dist/nodes/Aniwaffle/Aniwaffle.node.js');
const { AniwaffleApi } = require('../dist/credentials/AniwaffleApi.credentials.js');
const { version } = require('../package.json');
const { toVoiceItems } = require('../dist/nodes/Aniwaffle/lists.js');

const audio = (type = 'audio/mpeg') => ({
	statusCode: 200,
	headers: { 'content-type': type, 'x-audio-duration-ms': '1600', 'x-request-id': 'rq_1' },
	body: Buffer.from('sound'),
});
const refusal = (statusCode, body, headers = {}) => ({
	statusCode,
	headers,
	body: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)),
});

/** Runs the node on `texts`; `answers` are used in the order of the requests. */
async function run(texts, answers, { continueOnFail = false, options = {} } = {}) {
	const sent = [];
	const context = {
		getInputData: () => texts.map((text) => ({ json: { text } })),
		getNode: () => ({ name: 'Aniwaffle', type: 'aniwaffle', typeVersion: 1, parameters: {} }),
		getNodeParameter: (name, i) =>
			({ text: texts[i], voice: 'builtin_voice_068', model: 'waffle:0.1-flash-preview', options })[
				name
			],
		continueOnFail: () => continueOnFail,
		helpers: {
			async httpRequestWithAuthentication(credential, request) {
				sent.push(request);
				const answer = answers.shift();
				if (answer instanceof Error) throw answer;
				return answer;
			},
			prepareBinaryData: async (data, fileName, mimeType) => ({ data, fileName, mimeType }),
		},
	};
	const [items] = await new Aniwaffle().execute.call(context);
	return { items, sent };
}

test('sends one request per item, text unchanged, and pairs the results', async () => {
	const { items, sent } = await run(['[laughing] <happy>a</happy>', 'b'], [audio(), audio()]);
	assert.deepEqual(sent.map(({ body }) => body), [
		{ input: '[laughing] <happy>a</happy>', voice: 'builtin_voice_068', model: 'waffle:0.1-flash-preview', response_format: 'mp3' },
		{ input: 'b', voice: 'builtin_voice_068', model: 'waffle:0.1-flash-preview', response_format: 'mp3' },
	]);
	assert.deepEqual(items.map(({ pairedItem }) => pairedItem), [{ item: 0 }, { item: 1 }]);
	assert.equal(items[0].binary.data.fileName, 'speech.mp3');
	assert.equal(items[0].json.durationMs, 1600);
});

test('names the file after the format that was delivered', async () => {
	const options = { outputFormat: 'mp3', fileName: 'line', binaryPropertyName: 'voice' };
	const { items } = await run(['a'], [audio('audio/wav')], { options });
	assert.equal(items[0].binary.voice.fileName, 'line.wav');
});

test('shows the detail of a refusal, the item and what to do', async () => {
	const answer = refusal(401, { code: 'unauthorized', detail: 'Invalid API key or token.', request_id: 'rq_2' });
	await assert.rejects(run(['a', 'b'], [audio(), answer]), (error) => {
		assert.equal(error.message, 'Invalid API key or token.');
		assert.match(error.description, /replace the API key.*rq_2/);
		assert.equal(error.context.itemIndex, 1);
		return true;
	});
});

test('continue on fail keeps the good items in place', async () => {
	const answers = [audio(), refusal(400, { detail: 'text is empty.' }), audio()];
	const { items } = await run(['a', '', 'c'], answers, { continueOnFail: true });
	assert.deepEqual(items[1], { json: { error: 'text is empty.' }, pairedItem: { item: 1 } });
	assert.ok(items[0].binary && items[2].binary);
});

test('waits and repeats when the workspace is busy, and nothing else', async () => {
	const busy = refusal(429, { detail: 'Busy.' }, { 'retry-after': '1' });
	assert.equal((await run(['a'], [busy, audio()])).sent.length, 2);
	await assert.rejects(run(['a'], [refusal(502, '<html>'.repeat(999)), audio()]), (error) => {
		assert.equal(error.message, 'Aniwaffle answered with HTTP status 502');
		assert.ok(!JSON.stringify(error).includes('<html>'));
		return true;
	});
});

test('names the item and the reason when there is no answer', async () => {
	const { NodeApiError } = require('n8n-workflow');
	const wrapped = new NodeApiError({ name: 'Aniwaffle' }, { message: 'offline', code: 'ENOTFOUND' });
	await assert.rejects(run(['a', 'b'], [audio(), wrapped]), (error) => {
		assert.equal(error.message, 'Could not get an answer from Aniwaffle');
		assert.match(error.description, /aniwaffle\.com/);
		assert.equal(error.context.itemIndex, 1);
		return true;
	});
});

test('lists built-in voices first and leaves out voices no Waffle model can use', () => {
	const formats = ['pcm_24000', 'pcm_44100', 'pcm_48000'];
	const models = [{ id: 'waffle:x', name: 'X', output_formats: formats }];
	const voices = [
		{ id: 'other', name: 'Alexandra', output_formats: ['opus_48000_64', 'pcm_24000'] },
		{ id: 'own-voice-00000001', name: 'Nagi', output_formats: formats },
		{ id: 'builtin_voice_068', name: 'Nagi', output_formats: formats, commercial_use: 'prohibited' },
		{ id: 'builtin_voice_068', name: 'Kohana', output_formats: formats, commercial_use: 'allowed' },
	];
	assert.deepEqual(toVoiceItems(voices, models), [
		{ name: 'Kohana', value: 'builtin_voice_068' },
		{ name: 'Nagi (non-commercial)', value: 'builtin_voice_068' },
		{ name: 'Nagi [00000001]', value: 'own-voice-00000001' },
	]);
});

test('names the package and its version on every request', async () => {
	const { sent } = await run(['a'], [audio()]);
	for (const { headers } of [sent[0], new AniwaffleApi().test.request]) {
		assert.deepEqual(headers, { 'X-Aniwaffle-Client': `n8n/${version}` });
		assert.match(headers['X-Aniwaffle-Client'], /^([a-z][a-z0-9-]{0,31})\/([0-9A-Za-z][0-9A-Za-z.+-]{0,39})$/);
	}
});

test('explains a request that was cut off because it took too long', async () => {
	const answer = refusal(524, { title: 'Error 524', detail: 'The origin web server did not return a complete response.' });
	await assert.rejects(run(['a'], [answer]), (error) => {
		assert.equal(error.message, 'Aniwaffle did not finish the audio in time');
		assert.match(error.description, /up to 2,000 characters/);
		assert.equal(error.context.itemIndex, 0);
		return true;
	});
});
