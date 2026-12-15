export function waNumber(phone: string): string | null {
	const digits = phone.replace(/[\s+-]/g, '');
	if (/^\d{10}$/.test(digits)) return '91' + digits;
	if (/^0\d{10}$/.test(digits)) return '91' + digits.slice(1);
	return /^91\d{10}$/.test(digits) ? digits : null;
}

export function waLink(text: string, phone?: string | null): string {
	return `https://wa.me/${waNumber(phone ?? '') ?? ''}?text=${encodeURIComponent(text)}`;
}
