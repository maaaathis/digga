'use client';

import { createZufence, type ZufenceClient } from '@zufence/browser';
import { type FC, useEffect } from 'react';

import { reportLookup } from '@/app/actions/lookup-check';

const ZUFENCE_SITE_KEY = process.env.NEXT_PUBLIC_ZUFENCE_SITE_KEY;

let client: ZufenceClient | null = null;

function getClient(siteKey: string) {
	if (!client) {
		client = createZufence({ publishableKey: siteKey });
		client.start();
	}
	return client;
}

/**
 * Solves the captcha in the background for every lookup and reports it.
 * Never blocks, never prompts: the result is only monitored in Zufence.
 */
const LookupCheck: FC<{ domain: string }> = ({ domain }) => {
	useEffect(() => {
		if (!ZUFENCE_SITE_KEY) return;
		let cancelled = false;

		const run = async () => {
			const result = await getClient(ZUFENCE_SITE_KEY)
				.getToken({ action: 'lookup', hold: false })
				.catch(() => null);
			if (cancelled) return;
			const token = result && 'token' in result ? result.token : null;
			await reportLookup(domain, token).catch(() => undefined);
		};

		const idle =
			window.requestIdleCallback ?? ((callback: () => void) => window.setTimeout(callback, 1));
		const cancelIdle = window.cancelIdleCallback ?? window.clearTimeout;
		const handle = idle(() => void run(), { timeout: 2000 });

		return () => {
			cancelled = true;
			cancelIdle(handle);
		};
	}, [domain]);

	return null;
};

export default LookupCheck;
