/**
 * Shown for any page opened without signal that isn't kept on the phone. It is made here, without
 * scripts or files, so there is nothing else to load. In both languages: the worker can't tell
 * which one this person uses.
 */
export function noInternetPage(attendance: boolean) {
	const link = attendance
		? '<a class="plain" href="/attendance">Take attendance<br><span lang="hi">हाज़िरी लगाएँ</span></a>'
		: '';
	return new Response(
		`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>No internet · YogFit</title>
<style>
body{margin:0;min-height:100dvh;display:grid;place-items:center;font:1.125rem/1.5 system-ui,sans-serif;background:Canvas;color:CanvasText}
main{box-sizing:border-box;width:100%;max-width:26rem;padding:1.5rem;text-align:center}
h1{font-size:1.5rem;margin:0}
p{margin:.75rem 0 1.5rem}
a{display:block;padding:.75rem 1rem;margin-top:.75rem;border:2px solid #0b3247;border-radius:.75rem;background:#0b3247;color:#fff;font-weight:600;text-decoration:none}
a.plain{background:Canvas;color:CanvasText;border-color:GrayText}
a:focus-visible{outline:3px solid Highlight;outline-offset:3px}
</style>
</head>
<body>
<main>
<h1>No internet<br><span lang="hi">इंटरनेट नहीं है</span></h1>
<p>Check your connection, then try again.<br><span lang="hi">कनेक्शन देखें और फिर कोशिश करें।</span></p>
<a href="">Try again<br><span lang="hi">फिर कोशिश करें</span></a>
${link}
</main>
</body>
</html>`,
		{
			status: 503,
			headers: {
				'content-type': 'text/html; charset=utf-8',
				'cache-control': 'no-store',
				'content-security-policy':
					"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
			}
		}
	);
}
