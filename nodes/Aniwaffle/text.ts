const PAIRED_TAGS =
	'happy|sad|angry|afraid|disgusted|surprised|embarrassed|aroused|whispering|shouting|center|(?:left|right):(?:near|far)';
const SOUND_TAGS = 'sighing|gasping|panting|sniffing|laughing|groaning|crying|coughing|licking';

const THINKING_START = /^\s*<think(?:ing)?(?=[\s/>]|$)/i;
const THINKING_TAG = /<(\/?)think(?:ing)?(?=[\s/>]|$)[^>]*>?/gi;

/** `[words](url "title")`, also as an image. The URL may hold one pair of brackets. */
const LINK = /!?\[([^[\]\n]*)\]\([^\s()]*(?:\([^\s()]*\)[^\s()]*)?(?:\s+"[^"\n]*")?\)/;
const WAFFLE_MARKUP = `\\\\[\\\\[\\]<>]|</?(?:${PAIRED_TAGS})>|\\[(?:${SOUND_TAGS})\\]`;
const MARKUP = new RegExp(`${LINK.source}|${WAFFLE_MARKUP}|[[<\\\\]`, 'g');

/** Some models send only the closing tag of their thinking. */
const startsWithThinking = (text: string) =>
	THINKING_START.test(text) || text.matchAll(THINKING_TAG).next().value?.[1] === '/';

/** Drops the thinking a text starts with, nested blocks included. A block without an end takes the rest. */
function dropThinking(text: string): string {
	while (startsWithThinking(text)) {
		let depth = 0;
		let end = text.length;
		for (const tag of text.matchAll(THINKING_TAG)) {
			depth += tag[1] ? -1 : 1;
			if (depth <= 0) {
				end = tag.index + tag[0].length;
				break;
			}
		}
		text = text.slice(end);
	}
	return text;
}

const escapeMarkup = (text: string): string =>
	text.replace(MARKUP, (match: string, linkWords?: string) => {
		if (linkWords !== undefined) return escapeMarkup(linkWords);
		return match.length === 1 ? `\\${match}` : match;
	});

/**
 * The text to send: without an AI's thinking and link addresses. Waffle tags and escapes stay, and any
 * other `[`, `<` or `\` is escaped, because Aniwaffle refuses a text with an unknown tag.
 */
export const toSpeech = (text: string) => escapeMarkup(dropThinking(text)).trim();
