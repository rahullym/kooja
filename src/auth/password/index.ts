import { fileURLToPath } from "node:url";
import type { AuthProviderDescriptor } from "emdash";
import { PROVIDER_ID, STORAGE_CONFIG } from "./config";

const here = (file: string) => fileURLToPath(new URL(file, import.meta.url));

/** Username + password sign-in for the EmDash admin. Passwords are set at /account/password. */
export function passwordLogin(): AuthProviderDescriptor {
	return {
		id: PROVIDER_ID,
		label: "Username and password",
		adminEntry: here("./admin.tsx"),
		routes: [{ pattern: "/_emdash/api/auth/password/login", entrypoint: here("./login.ts") }],
		publicRoutes: ["/_emdash/api/auth/password/login"],
		storage: STORAGE_CONFIG,
	};
}
