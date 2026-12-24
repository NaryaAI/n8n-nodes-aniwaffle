import { version } from '../../package.json';

/** Sent with every request, so that Aniwaffle can tell which integration and version made it. */
export const CLIENT_HEADER = { 'X-Aniwaffle-Client': `n8n/${version}` };
