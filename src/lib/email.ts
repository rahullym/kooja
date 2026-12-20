// Sends the site's notification emails (quote requests).
//
// On AWS the site sends through Amazon SES: set SES_REGION. The credentials are
// SES_ACCESS_KEY_ID / SES_SECRET_ACCESS_KEY, or else the S3_* pair, because the
// app's IAM user (kooja-app) is allowed both the media bucket and SES. The
// sender's domain (koojopowdercoating.com) must be verified in SES.
// Without SES_REGION it falls back to Resend (RESEND_API_KEY), as on Vercel.
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { Resend } from "resend";

export type Mail = {
	from: string;
	to: string;
	replyTo?: string;
	subject: string;
	text: string;
	html: string;
};

export type SendResult = { ok: true; id?: string } | { ok: false; error: string };

const env = (key: string) => process.env[key] || (import.meta.env[key] as string | undefined);

let ses: SESv2Client | undefined;

function sesClient(region: string): SESv2Client {
	if (ses) return ses;
	const accessKeyId = env("SES_ACCESS_KEY_ID") || env("S3_ACCESS_KEY_ID");
	const secretAccessKey = env("SES_SECRET_ACCESS_KEY") || env("S3_SECRET_ACCESS_KEY");
	ses = new SESv2Client({
		region,
		// Without explicit keys the SDK's default chain is used (an attached IAM role).
		...(accessKeyId && secretAccessKey && { credentials: { accessKeyId, secretAccessKey } }),
	});
	return ses;
}

/** Whether any email provider is configured. */
export function emailConfigured(): boolean {
	return !!(env("SES_REGION") || env("RESEND_API_KEY"));
}

export async function sendMail(mail: Mail): Promise<SendResult> {
	const region = env("SES_REGION");
	if (region) {
		try {
			const res = await sesClient(region).send(
				new SendEmailCommand({
					FromEmailAddress: mail.from,
					Destination: { ToAddresses: [mail.to] },
					ReplyToAddresses: mail.replyTo ? [mail.replyTo] : undefined,
					Content: {
						Simple: {
							Subject: { Data: mail.subject, Charset: "UTF-8" },
							Body: {
								Text: { Data: mail.text, Charset: "UTF-8" },
								Html: { Data: mail.html, Charset: "UTF-8" },
							},
						},
					},
				}),
			);
			return { ok: true, id: res.MessageId };
		} catch (err) {
			return { ok: false, error: `SES: ${err instanceof Error ? err.message : String(err)}` };
		}
	}

	const apiKey = env("RESEND_API_KEY");
	if (!apiKey) return { ok: false, error: "No email provider configured (SES_REGION or RESEND_API_KEY)." };
	const { data, error } = await new Resend(apiKey).emails.send(mail);
	return error ? { ok: false, error: `Resend: ${error.message}` } : { ok: true, id: data?.id };
}
