/** Give the browser time to start the download before releasing the file. */
export function saveFile(bytes: Uint8Array, fileName: string, type: string) {
	const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
	const anchor = document.createElement('a');
	anchor.href = url;
	anchor.download = fileName;
	document.body.appendChild(anchor);
	anchor.click();
	anchor.remove();
	setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Download when file sharing is unavailable, but respect a cancelled share. */
export async function shareFile(bytes: Uint8Array, fileName: string, type: string) {
	if (navigator.canShare && navigator.share) {
		try {
			const files = [new File([bytes as BlobPart], fileName, { type })];
			if (navigator.canShare({ files })) {
				await navigator.share({ files, title: fileName });
				return;
			}
		} catch (error) {
			if ((error as DOMException).name === 'AbortError') return;
		}
	}
	saveFile(bytes, fileName, type);
}
