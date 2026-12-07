export const PROVIDER_ID = "password";

export const STORAGE_CONFIG = {
	// id: lower-cased username
	logins: { indexes: ["userId"] },
	// id: "user:<username>" or "ip:<address>"
	attempts: { indexes: [] },
};
