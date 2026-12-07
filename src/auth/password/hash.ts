import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// scrypt with Node's defaults (N=16384, r=8, p=1); stored as "scrypt$<salt>$<key>" in base64.
const KEY_LENGTH = 64;

function derive(password: string, salt: Buffer): Promise<Buffer> {
	return new Promise((resolve, reject) =>
		scrypt(password.normalize("NFKC"), salt, KEY_LENGTH, (err, key) => (err ? reject(err) : resolve(key))),
	);
}

export async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(16);
	const key = await derive(password, salt);
	return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

// A hash of a random password, checked when the username is unknown so both cases take the same time.
const DUMMY_HASH = hashPassword(randomBytes(16).toString("hex"));

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
	const [scheme, salt, key] = (stored ?? (await DUMMY_HASH)).split("$");
	if (scheme !== "scrypt" || !salt || !key) return false;
	const expected = Buffer.from(key, "base64");
	const actual = await derive(password, Buffer.from(salt, "base64"));
	return expected.length === actual.length && timingSafeEqual(expected, actual) && stored != null;
}
