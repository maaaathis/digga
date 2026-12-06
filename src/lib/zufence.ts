import 'server-only';

const VERIFY_URL = `${process.env.ZUFENCE_API_URL ?? 'https://api.zufence.com'}/v1/captcha/verify`;

export function isZufenceEnabled(): boolean {
	return Boolean(process.env.ZUFENCE_SECRET_KEY);
}

export type ZufenceVerification = { ok: true } | { ok: false; verdict?: string };

export async function verifyZufence(
	token: string | null | undefined,
): Promise<ZufenceVerification> {
	const secret = process.env.ZUFENCE_SECRET_KEY;
	if (!secret) return { ok: false };
	if (!token) return { ok: false, verdict: 'missing' };

	try {
		const response = await fetch(VERIFY_URL, {
			method: 'POST',
			headers: {
				'Authorization': `Bearer ${secret}`,
				'Content-Type': 'application/json',
				'Accept': 'application/json',
			},
			body: JSON.stringify({ token }),
			signal: AbortSignal.timeout(3000),
		});
		if (!response.ok) {
			console.error('Zufence verify failed with status', response.status);
			return { ok: false };
		}
		const data = (await response.json()) as { valid?: boolean; verdict?: string };
		return data.valid === true ? { ok: true } : { ok: false, verdict: data.verdict };
	} catch (error) {
		console.error('Zufence verify failed:', error);
		return { ok: false };
	}
}
