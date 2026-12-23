import { getAuth } from '#lib/server/auth.ts';
import { claudeUrl, database } from '#lib/server/db/index.ts';
import { serveMcp } from '#lib/server/mcp/serve.ts';
import type { RequestHandler } from './$types';

/** Where Claude connects with an API key (More → API keys). */
const answer: RequestHandler = ({ request }) =>
	serveMcp(request, { database, keys: getAuth().api, claudeUrl });

export const POST = answer;
export const GET = answer;
export const DELETE = answer;
