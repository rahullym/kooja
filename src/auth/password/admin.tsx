import { useState, type FormEvent } from "react";

const field = { display: "block", width: "100%", padding: "0.55rem 0.7rem", marginTop: "0.25rem", border: "1px solid #c9c9c9", borderRadius: 6, font: "inherit", boxSizing: "border-box" } as const;

// The admin shows a provider's LoginForm only after its LoginButton is clicked.
export function LoginButton() {
	return (
		<button type="button" style={{ ...field, marginTop: 0, cursor: "pointer", fontWeight: 600, background: "transparent" }}>
			Sign in with username and password
		</button>
	);
}

export function LoginForm() {
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		setBusy(true);
		setError(null);
		try {
			const res = await fetch("/_emdash/api/auth/password/login", {
				method: "POST",
				credentials: "same-origin",
				headers: { "Content-Type": "application/json", "X-EmDash-Request": "1" },
				body: JSON.stringify({ username: form.get("username"), password: form.get("password") }),
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok || !data.success) throw new Error(data.error || "Sign-in failed.");
			const next = new URLSearchParams(location.search).get("redirect");
			location.assign(next?.startsWith("/_emdash/") ? next : "/_emdash/admin");
		} catch (err) {
			setError(err instanceof Error ? err.message : "Sign-in failed.");
			setBusy(false);
		}
	}

	return (
		<form onSubmit={submit} style={{ display: "grid", gap: "0.75rem", textAlign: "left" }}>
			<label>
				Username
				<input name="username" autoComplete="username" required maxLength={64} style={field} />
			</label>
			<label>
				Password
				<input name="password" type="password" autoComplete="current-password" required maxLength={1024} style={field} />
			</label>
			{error && (
				<p role="alert" style={{ color: "#b42318", margin: 0 }}>
					{error}
				</p>
			)}
			<button type="submit" disabled={busy} style={{ ...field, marginTop: 0, cursor: "pointer", fontWeight: 600, background: "#161412", color: "#fff", border: 0 }}>
				{busy ? "Signing in…" : "Sign in with password"}
			</button>
		</form>
	);
}

export const loginHelp = "Sign in with the username and password set at /account/password.";
