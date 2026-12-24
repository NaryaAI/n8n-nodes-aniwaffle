// Runs the built text preparation (npm run build).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const { toSpeech } = createRequire(import.meta.url)('../dist/nodes/Aniwaffle/text.js');

const check = (rows) => {
	for (const [input, expected] of rows) assert.equal(toSpeech(input), expected, input);
};
const same = (rows) => check(rows.map((text) => [text, text]));

test('drops the thinking a text starts with', () => {
	check([
		['<think>plan</think>Hi', 'Hi'],
		['\n <thinking>plan</thinking>\n\nHi', 'Hi'],
		['<THINK id="a>b" x>plan</Think >Hi', 'Hi'],
		['<think>a<think>b</think>c</think>Hi', 'Hi'],
		['<think>a</think> <think>b</think>Hi', 'Hi'],
		['<think>a [link](u) `</think>Hi', 'Hi'],
	]);
});

test('drops the thinking before a closing tag that no opening tag precedes', () => {
	check([
		['plan</think>Hi', 'Hi'],
		['Plan [1].\n</THINKING>\n\nHi', 'Hi'],
		['<think>a</think>b</think>Hi', 'Hi'],
		['a</think><think>b</think>Hi', 'Hi'],
		['a</thinker>Hi', 'a\\</thinker>Hi'],
	]);
});

test('drops everything if that thinking has no end', () => {
	check(['<think>private', '<think', '<think>a<think>b</think>Hi'].map((text) => [text, '']));
});

test('speaks a thinking tag anywhere else', () => {
	check([
		['Write <think> first.', 'Write \\<think> first.'],
		['Hi <think>a</think>', 'Hi \\<think>a\\</think>'],
		['<thinker>Hi', '\\<thinker>Hi'],
	]);
});

test('keeps the words of links and images', () => {
	check([
		['Read [this](https://example.org).', 'Read this.'],
		['![a cat](cat.png "Cat") and ![](b.png)!', 'a cat and !'],
		['[猫](https://ja.wikipedia.org/wiki/猫_(動物))です', '猫です'],
		['[laughing](https://example.org)', 'laughing'],
		['[a < b](u)', 'a \\< b'],
		['[docs][ref]', '\\[docs]\\[ref]'],
		['\\[a](b)', '\\[a](b)'],
	]);
});

test('keeps Waffle tags and escapes, also those Aniwaffle will refuse', () => {
	same([
		'<happy>Hi!</happy> [laughing] <whispering>Bye.</whispering>',
		'<left:near><sad>Here.</sad></left:near> <center>There.</center>',
		'<happy>Hi',
		'Press \\[Enter\\] or \\<Tab\\>, not \\\\',
	]);
});

test('escapes all other markup, so that it is spoken', () => {
	check([
		['Press [Enter]', 'Press \\[Enter]'],
		['[happy] [Laughing] <laughing>', '\\[happy] \\[Laughing] \\<laughing>'],
		['<Happy>a</b> <left>', '\\<Happy>a\\</b> \\<left>'],
		['a < b > c', 'a \\< b > c'],
		['C:\\path', 'C:\\\\path'],
		['**bold** `code` 「猫」【朗読】🐈', '**bold** `code` 「猫」【朗読】🐈'],
	]);
});

test('reads long text in linear time', () => {
	const units = ['<think>', '</think>', '<think></think>', '<', '[', '[a](', '[a](b', '[a](b(c)', '[a](b "', '![', '\\', ' '];
	for (const unit of units) {
		const start = performance.now();
		toSpeech(unit.repeat(200_000 / unit.length));
		toSpeech(`x${unit.repeat(200_000 / unit.length)}`);
		// Generous for a busy machine. Quadratic time would take minutes.
		assert.ok(performance.now() - start < 20_000, unit);
	}
});
