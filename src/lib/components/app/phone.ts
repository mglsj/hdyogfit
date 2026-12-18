/**
 * The national ten digits of an Indian mobile number typed or pasted in any common form
 * (+91, 0 or 091 in front, spaces or dashes), or null when digits would be left over:
 * cutting those off could turn it into someone else's number.
 */
export function nationalDigits(text: string): string | null {
	const digits = text.replace(/\D/g, '');
	for (const prefix of ['091', '91', '0']) {
		if (digits.length === 10 + prefix.length && digits.startsWith(prefix)) {
			return digits.slice(prefix.length);
		}
	}
	return digits.length <= 10 ? digits : null;
}
