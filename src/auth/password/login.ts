import type { APIContext, APIRoute } from "astro";
import { verifyPassword } from "./hash";
import { normalizeUsername, passwordStorage, type Attempts } from "./storage";

export const prerender = false;

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;

const json = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
	});
const FAILED = { success: false, error: "Wrong username or password." };

// The Amplify adapter has no clientAddress (reading it throws). There, CloudFront appends the visitor's
// address to X-Forwarded-For, so the last entry is the one a visitor cannot forge.
function visitorAddress(context: APIContext) {
	try {
		return context.clientAddress;
	} catch {
		return context.request.headers.get("x-forwarded-for")?.split(",").pop()?.trim() || "unknown";
	}
}

export const POST: APIRoute = async (context) => {
	const { request, locals, session } = context;
	// Same-origin JS only: the header can't be set cross-site without a CORS preflight we never allow.
	if (request.headers.get("X-EmDash-Request") !== "1") return json(403, { success: false, error: "Forbidden" });
	const db = locals.emdash?.db;
	if (!db || !session) return json(500, { success: false, error: "Login is unavailable." });

	let body: { username?: unknown; password?: unknown };
	try {
		body = await request.json();
	} catch {
		return json(400, FAILED);
	}
	if (typeof body.username !== "string" || typeof body.password !== "string" || body.password.length > 1024) {
		return json(400, FAILED);
	}
	const username = normalizeUsername(body.username);
	const { logins, attempts } = passwordStorage(db);
	const keys = [`user:${username}`, `ip:${visitorAddress(context)}`];

	const now = Date.now();
	const counts = await attempts.getMany(keys);
	if (keys.some((k) => (counts.get(k)?.lockedUntil ?? 0) > now)) {
		return json(429, { success: false, error: "Too many attempts. Try again in 15 minutes." });
	}

	const login = await logins.get(username);
	const ok = await verifyPassword(body.password, login?.hash);
	const user = ok && login
		? await db.selectFrom("users").select(["id", "disabled"]).where("id", "=", login.userId).executeTakeFirst()
		: undefined;

	if (!user || user.disabled) {
		await attempts.putMany(
			keys.map((id) => {
				const prev: Attempts = counts.get(id) ?? { count: 0, lockedUntil: 0 };
				const count = prev.lockedUntil && prev.lockedUntil <= now ? 1 : prev.count + 1;
				return { id, data: { count, lockedUntil: count >= MAX_FAILURES ? now + LOCK_MS : 0 } };
			}),
		);
		return json(401, FAILED);
	}

	await attempts.deleteMany(keys);
	await session.regenerate();
	session.set("user", { id: user.id });
	return json(200, { success: true });
};
