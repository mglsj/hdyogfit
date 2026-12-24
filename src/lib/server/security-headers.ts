/**
 * Headers every answer from the app carries. The rules on scripts and framing are in the
 * Content-Security-Policy (vite.config.ts), which pages also get; these cover the rest.
 */
export function secureHeaders(response: Response, options: { https: boolean; signedIn: boolean }) {
	// Some answers (redirects made by the platform, sign-in) come with headers that can't change.
	const answer = new Response(response.body, response);
	const { headers } = answer;
	// No other site may show the app inside its own page.
	headers.set('x-frame-options', 'DENY');
	headers.set('x-content-type-options', 'nosniff');
	// Links out (WhatsApp) don't say which member's page they came from.
	headers.set('referrer-policy', 'strict-origin-when-cross-origin');
	headers.set('permissions-policy', 'camera=(), microphone=(), geolocation=()');
	if (options.https) headers.set('strict-transport-security', 'max-age=31536000');
	// Pages hold personal records: nothing in between, nor the browser, keeps a copy.
	if (options.signedIn && !headers.has('cache-control'))
		headers.set('cache-control', 'private, no-store');
	return answer;
}
