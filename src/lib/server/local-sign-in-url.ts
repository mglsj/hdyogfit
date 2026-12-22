/** Where scripts/local-sign-in.ts answers for an app at this address: 10000 ports up. */
export function localSignInUrl(origin: string) {
	return `http://127.0.0.1:${Number(new URL(origin).port || 80) + 10_000}`;
}
