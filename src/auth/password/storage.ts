import type { StorageCollection } from "emdash";
import { getAuthProviderStorage } from "emdash/api/route-utils";
import { PROVIDER_ID, STORAGE_CONFIG } from "./config";

export type Login = { userId: string; hash: string };
export type Attempts = { count: number; lockedUntil: number };

export function passwordStorage(db: Parameters<typeof getAuthProviderStorage>[0]) {
	const s = getAuthProviderStorage(db, PROVIDER_ID, STORAGE_CONFIG);
	return { logins: s.logins as StorageCollection<Login>, attempts: s.attempts as StorageCollection<Attempts> };
}

export const normalizeUsername = (u: string) => u.trim().toLowerCase();
export const USERNAME_RE = /^[a-z0-9._@-]{3,64}$/;
