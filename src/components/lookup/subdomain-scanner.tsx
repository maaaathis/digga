'use client';

import { AlertTriangle, Layers, Loader2, Play, SearchX, ShieldCheck } from 'lucide-react';
import { type FC, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { ZufenceCaptcha, type ZufenceCaptchaHandle } from '@zufence/browser/react';

import { type SubdomainScanResult, scanSubdomains } from '@/app/lookup/[domain]/subdomains/actions';
import StateNotice from '@/components/lookup/state-notice';
import SubdomainResults from '@/components/lookup/subdomain-results';
import TurnstileWidget from '@/components/turnstile-widget';
import { Button } from '@/components/ui/button';
import { trackEvent } from '@/lib/analytics';
import type { SubfinderIncompleteReason } from '@/lib/subdomains';

type SubdomainScannerProps = {
	domain: string;
	tld?: string;
};

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
const ZUFENCE_SITE_KEY = process.env.NEXT_PUBLIC_ZUFENCE_SITE_KEY;

const SubdomainScanner: FC<SubdomainScannerProps> = ({ domain, tld }) => {
	const [result, setResult] = useState<SubdomainScanResult | null>(null);
	const [pending, startTransition] = useTransition();
	const [captchaToken, setCaptchaToken] = useState<string | null>(null);
	const [captchaReset, setCaptchaReset] = useState(0);
	const zufenceRef = useRef<ZufenceCaptchaHandle>(null);

	const captchaRequired = Boolean(ZUFENCE_SITE_KEY || TURNSTILE_SITE_KEY);

	const captcha = ZUFENCE_SITE_KEY ? (
		<ZufenceCaptcha
			ref={zufenceRef}
			siteKey={ZUFENCE_SITE_KEY}
			action="subdomain_scan"
			onVerify={setCaptchaToken}
			onExpire={() => setCaptchaToken(null)}
		/>
	) : TURNSTILE_SITE_KEY ? (
		<TurnstileWidget
			siteKey={TURNSTILE_SITE_KEY}
			onVerify={setCaptchaToken}
			onExpire={() => setCaptchaToken(null)}
			resetSignal={captchaReset}
		/>
	) : null;

	const onScan = () => {
		if (captchaRequired && !captchaToken) {
			toast.error('Please complete the verification first.');
			return;
		}

		trackEvent('subdomain-scan', { domain, tld });

		const tokenForScan = captchaToken;
		setResult(null);
		startTransition(async () => {
			const next = await scanSubdomains(domain, tokenForScan);
			setResult(next);
			if (captchaRequired) {
				setCaptchaToken(null);
				zufenceRef.current?.reset();
				setCaptchaReset(value => value + 1);
			}
			if (next.kind === 'ok' && next.incomplete && next.subdomains.length > 0) {
				toast.warning(`Found ${next.subdomains.length} subdomains, results are incomplete`);
			} else if (next.kind === 'ok' && next.subdomains.length > 0) {
				toast.success(`Found ${next.subdomains.length} subdomains`);
			} else if (next.kind === 'rate-limited') {
				toast.error('Slow down a bit. Try again in a minute.');
			} else if (next.kind === 'busy') {
				toast.error('Scanner is at capacity. Try again in a moment.');
			} else if (next.kind === 'captcha-failed') {
				toast.error('Verification failed. Please try again.');
			} else if (next.kind === 'unavailable') {
				toast.error('Subdomain discovery is unavailable right now.');
			}
		});
	};

	const hasResults = result?.kind === 'ok' && result.subdomains.length > 0;
	const isEmpty = result?.kind === 'ok' && result.subdomains.length === 0;
	const errorMessage = result ? errorTextFor(result) : null;

	if (hasResults && result?.kind === 'ok') {
		return (
			<div className="space-y-4">
				<div className="flex items-center justify-between gap-3">
					<p className="text-muted-foreground text-sm">
						Subdomains for <span className="text-foreground font-mono">{domain}</span>
					</p>
					<Button
						variant="outline"
						size="sm"
						onClick={onScan}
						disabled={pending}
						className="gap-1.5 rounded-lg"
					>
						{pending ? (
							<Loader2 className="size-3.5 animate-spin" />
						) : (
							<Play className="size-3.5" />
						)}
						Rescan
					</Button>
				</div>
				{result.incomplete ? (
					<div
						role="status"
						className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm"
					>
						<AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
						<p className="text-foreground/90">{INCOMPLETE_COPY[result.incomplete]}</p>
					</div>
				) : null}
				<SubdomainResults domain={domain} subdomains={result.subdomains} tookMs={result.tookMs} />
				{captcha ? <div className="hidden">{captcha}</div> : null}
			</div>
		);
	}

	return (
		<StateNotice
			tone="neutral"
			icon={isEmpty ? <SearchX className="size-9" /> : <Layers className="size-9" />}
			title={
				<span aria-live="polite">{isEmpty ? 'No subdomains found' : 'Discover subdomains'}</span>
			}
			description={
				isEmpty ? (
					<>
						Our public sources have no records of subdomains for{' '}
						<span className="text-foreground font-mono wrap-break-word">{domain}</span>. Some may
						still exist.
					</>
				) : (
					'Passive enumeration from public sources. No active probes hit the target, results come from public records only.'
				)
			}
		>
			{isEmpty ? null : (
				<>
					<Button
						onClick={onScan}
						disabled={pending}
						size="lg"
						className="h-12 px-7 text-base font-semibold"
					>
						{pending ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
						Run scan
					</Button>

					{captcha ? (
						<div className="flex flex-col items-center gap-2">
							{captcha}
							<p className="text-muted-foreground flex items-center gap-1.5 text-xs">
								<ShieldCheck className="size-3.5" />A quick human check keeps the scanner free for
								everyone.
							</p>
						</div>
					) : null}

					{errorMessage ? (
						<p className="text-destructive mt-2 max-w-sm text-sm">{errorMessage}</p>
					) : null}
				</>
			)}
		</StateNotice>
	);
};

const INCOMPLETE_COPY: Record<SubfinderIncompleteReason, string> = {
	interrupted:
		'Incomplete results. Some sources did not finish in time, so this list may be missing subdomains. Rescan to try again.',
	limit:
		'Result limit reached. This domain has more subdomains than a single scan returns, so only the first part is shown.',
};

function errorTextFor(result: SubdomainScanResult): string | null {
	switch (result.kind) {
		case 'unavailable':
			return 'Subdomain discovery is unavailable right now. Please try again later.';
		case 'rate-limited':
			return `You hit the per IP rate limit. Try again in ${Math.ceil(
				result.retryAfterMs / 1000,
			)}s.`;
		case 'busy':
			return 'The scanner is at capacity right now. Give it a few seconds and try again.';
		case 'captcha-failed':
			return 'Human verification failed or expired. Please try the scan again.';
		case 'forbidden':
			return 'This endpoint is not available for automated traffic.';
		case 'timeout':
			return 'The scan timed out. Try again or pick a smaller scope.';
		case 'error':
			return result.message;
		default:
			return null;
	}
}

export default SubdomainScanner;
