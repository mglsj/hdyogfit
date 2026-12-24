/** Shared by every form on a page, so that they ask once between them (see LeaveGuard). */
export const leaving = {
	/** Leaving is decided: nobody asks again. */
	agreed: false,
	/** Attempts to leave that one form has already asked about. */
	asked: new WeakSet<object>()
};

/** Call after a save that ends by reloading the page. */
export function leaveFreely() {
	leaving.agreed = true;
}
