import type { IHttpRequestOptions } from 'n8n-workflow';

import { version } from '../../package.json';

const MEBIBYTE = 1024 * 1024;

export const MAX_LIST_BYTES = 4 * MEBIBYTE;
/** Eleven minutes of stereo WAV, the largest format. */
export const MAX_AUDIO_BYTES = 128 * MEBIBYTE;

/** For every request: the integration and its version, and no redirect that could take the key elsewhere. */
export const REQUEST_DEFAULTS = {
	headers: { 'X-Aniwaffle-Client': `n8n/${version}` },
	disableFollowRedirect: true,
} satisfies Partial<IHttpRequestOptions>;

/** HTTP libraries quote a header they cannot send, so a key they would refuse must not reach them. */
export function checkedKey(value: unknown): string {
	const key = String(value ?? '').trim();
	if (!/^[\x21-\x7e]+$/.test(key)) {
		throw new Error(
			'The API key is empty, or has a space or another character that no key contains. Copy it again from https://aniwaffle.com/app/keys.',
		);
	}
	return key;
}
