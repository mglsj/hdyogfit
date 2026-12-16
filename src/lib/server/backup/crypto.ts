const magic = new TextEncoder().encode('HYFBAK1');
const rsa = { name: 'RSA-OAEP', hash: 'SHA-256' };
const ivSize = 12;
const wrappedSize = 512; // RSA-4096

export function generateBackupKeys() {
	return crypto.subtle.generateKey(
		{ ...rsa, modulusLength: 4096, publicExponent: new Uint8Array([1, 0, 1]) },
		true,
		['encrypt', 'decrypt']
	);
}

export async function encrypt(bytes: Uint8Array, publicJwk: JsonWebKey) {
	const publicKey = await crypto.subtle.importKey('jwk', publicJwk, rsa, false, ['encrypt']);
	const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
	const iv = crypto.getRandomValues(new Uint8Array(ivSize));
	const wrapped = await crypto.subtle.encrypt(
		rsa,
		publicKey,
		await crypto.subtle.exportKey('raw', key)
	);
	if (wrapped.byteLength !== wrappedSize) throw Error('Expected RSA-4096 public key');
	const header = new Uint8Array(magic.length + wrappedSize + ivSize);
	header.set(magic);
	header.set(new Uint8Array(wrapped), magic.length);
	header.set(iv, magic.length + wrappedSize);
	const ciphertext = await crypto.subtle.encrypt(
		{ name: 'AES-GCM', iv, additionalData: header },
		key,
		bytes.slice()
	);
	const file = new Uint8Array(header.length + ciphertext.byteLength);
	file.set(header);
	file.set(new Uint8Array(ciphertext), header.length);
	return file;
}

export async function decrypt(file: Uint8Array, privateJwk: JsonWebKey) {
	const offset = magic.length + wrappedSize,
		start = offset + ivSize;
	if (file.length < start + 16 || !magic.every((v, i) => v === file[i]))
		throw Error('Invalid backup header');
	const privateKey = await crypto.subtle.importKey('jwk', privateJwk, rsa, false, ['decrypt']);
	const raw = await crypto.subtle.decrypt(rsa, privateKey, file.slice(magic.length, offset));
	if (raw.byteLength !== 32) throw Error('Invalid AES key');
	const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
	return new Uint8Array(
		await crypto.subtle.decrypt(
			{ name: 'AES-GCM', iv: file.slice(offset, start), additionalData: file.slice(0, start) },
			key,
			file.slice(start)
		)
	);
}
