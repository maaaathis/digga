'use server';

import { headers } from 'next/headers';

import { inspectUserAgent } from '@/lib/bot';
import { isValidLookupDomain, normalizeDomain } from '@/lib/domain';
import { ipFromHeaders } from '@/lib/rate-limit';
import { checkCaptcha, summarize, zufence } from '@/lib/zufence';

const LOOKUP_ACTION = 'lookup';

/**
 * Scores a domain lookup with the background captcha token. Monitoring only:
 * the lookup itself never waits for or depends on this.
 */
export async function reportLookup(domain: string, token: string | null): Promise<void> {
	if (!zufence) return;

	const headerStore = await headers();
	const userAgent = headerStore.get('user-agent');
	if (inspectUserAgent(userAgent).isBot) return;

	const normalized = normalizeDomain(domain);
	if (!isValidLookupDomain(normalized)) return;

	const ip = ipFromHeaders(headerStore);
	try {
		const assessment = await zufence.assess({
			event: LOOKUP_ACTION,
			token: token ?? undefined,
			ip: ip === 'unknown' ? undefined : ip,
			userAgent: userAgent ?? undefined,
			metadata: { domain: normalized },
		});
		const check = checkCaptcha(assessment, LOOKUP_ACTION);
		if (!check.ok || assessment.recommendedDecision !== 'allow') {
			console.info('Zufence flagged lookup:', check.reason, summarize(assessment));
		}
	} catch (error) {
		console.error('Zufence lookup assess failed:', error);
	}
}
