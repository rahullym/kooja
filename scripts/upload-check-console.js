// Diagnoses a failing CMS upload. Paste into the browser console (F12 → Console) on any page of
// https://www.koojopowdercoating.com/_emdash/admin while signed in.
// Uploads a small orange test JPEG the way the admin does, prints each step,
// then deletes the test image again.
(async () => {
	const api = "/_emdash/api/media";
	const H = { "X-EmDash-Request": "1" };
	const out = {};
	const c = Object.assign(document.createElement("canvas"), { width: 1200, height: 800 });
	const g = c.getContext("2d"); g.fillStyle = "#e8622c"; g.fillRect(0, 0, 1200, 800);
	const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
	const file = new File([blob], "Upload Check (1).JPG", { type: "image/jpeg" });

	// 1. Ask the site for an upload link.
	const r1 = await fetch(`${api}/upload-url`, { method: "POST", headers: { ...H, "Content-Type": "application/json" },
		body: JSON.stringify({ filename: file.name, contentType: file.type, size: file.size }) });
	const j1 = await r1.json().catch(() => ({}));
	out["1. upload-url"] = r1.ok ? "ok" : `${r1.status} ${j1.error?.code}: ${j1.error?.message}`;
	if (!r1.ok) return console.table(out);
	const info = j1.data;
	const target = new URL(info.uploadUrl, location.href);
	out["   upload goes to"] = target.origin === location.origin ? "this site (server upload)" : target.host;
	out["   link has old checksum"] = /checksum/i.test(info.uploadUrl) ? "YES (old build still live)" : "no";

	// 2. Send the file, as the admin does.
	try {
		const r2 = await fetch(info.uploadUrl, { method: info.method, headers: { ...info.headers, "Content-Type": file.type }, body: file });
		const t2 = await r2.text();
		out["2. upload to storage"] = r2.ok ? "ok" : `${r2.status} ${(t2.match(/<Code>([^<]+)/) || [])[1] || ""} ${(t2.match(/<Message>([^<]+)/) || [])[1] || t2.slice(0, 150)}`;
		if (!r2.ok) return console.table(out);
	} catch (e) {
		out["2. upload to storage"] = `BLOCKED by the browser (${e.message}) - the bucket's CORS settings don't allow PUT from ${location.origin}`;
		return console.table(out);
	}

	// 3. Confirm, so the image becomes ready in the library.
	const r3 = await fetch(`${api}/${info.mediaId}/confirm`, { method: "POST", headers: { ...H, "Content-Type": "application/json" },
		body: JSON.stringify({ size: file.size, width: 1200, height: 800 }) });
	const j3 = await r3.json().catch(() => ({}));
	out["3. confirm"] = r3.ok ? `ok - saved as ${j3.data.item.filename}` : `${r3.status} ${j3.error?.code}: ${j3.error?.message}`;

	// 4. Clean up the test image.
	if (r3.ok) await fetch(`${api}/${info.mediaId}`, { method: "DELETE", headers: H });
	out["4. test image removed"] = r3.ok ? "yes" : "n/a";
	console.table(out);
})();
