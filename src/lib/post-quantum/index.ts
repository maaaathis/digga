import 'server-only';

import { headers } from 'next/headers';
import { cache as requestCache } from 'react';

import { resolvePublicAddress } from '@/lib/net-guard';
import { runPostQuantumProbe, TlsAlertError } from '@/lib/post-quantum/probe';
import { type PostQuantumReport, scorePostQuantum } from '@/lib/post-quantum/scoring';
import { consumeToken, ipFromHeaders, sweepBuckets } from '@/lib/rate-limit';

export type PostQuantumErrorReason =
	'timeout' | 'refused' | 'dns' | 'blocked' | 'handshake' | 'rate-limited' | 'unknown';

export type PostQuantumResult =
	| { kind: 'ok'; report: PostQuantumReport }
	| { kind: 'error'; reason: PostQuantumErrorReason; retryAfterMs?: number };

const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX = 500;
const DNS_TIMEOUT_MS = 5000;

const cache = new Map<string, { report: PostQuantumReport; expiresAt: number }>();
const inflight = new Map<string, Promise<PostQuantumResult>>();

function readCache(host: string): PostQuantumReport | null {
	const entry = cache.get(host);
	if (!entry) return null;
	if (entry.expiresAt > Date.now()) return entry.report;
	cache.delete(host);
	return null;
}

function writeCache(host: string, report: PostQuantumReport) {
	if (cache.size >= CACHE_MAX) {
		const oldest = cache.keys().next().value;
		if (oldest) cache.delete(oldest);
	}
	cache.set(host, { report, expiresAt: Date.now() + CACHE_TTL_MS });
}

function classify(error: unknown): PostQuantumErrorReason {
	if (error instanceof TlsAlertError) return 'handshake';
	const errno = error as NodeJS.ErrnoException;
	if (errno?.name === 'TimeoutError') return 'timeout';
	switch (errno?.code) {
		case 'ETIMEDOUT':
			return 'timeout';
		case 'ECONNREFUSED':
		case 'ECONNRESET':
		case 'EHOSTUNREACH':
		case 'ENETUNREACH':
			return 'refused';
		case 'ENOTFOUND':
		case 'ENODATA':
		case 'EAI_AGAIN':
			return 'dns';
		case 'ERR_BLOCKED_ADDRESS':
			return 'blocked';
		default:
			return 'unknown';
	}
}

async function scan(host: string): Promise<PostQuantumResult> {
	try {
		const target = await resolvePublicAddress(host, {
			signal: AbortSignal.timeout(DNS_TIMEOUT_MS),
		});
		const report = scorePostQuantum(await runPostQuantumProbe(host, target.address));
		if (report.cacheable) writeCache(host, report);
		return { kind: 'ok', report };
	} catch (error) {
		return { kind: 'error', reason: classify(error) };
	}
}

/**
 * Runs the post-quantum TLS probe for `host`. Each scan opens about six short
 * connections to the target, so results are cached per host and fresh scans
 * are rate limited per client IP to keep digga from being used as a scanner.
 * Memoized per request so metadata and page share one result and one token.
 */
export const getPostQuantumReport = requestCache(async function getPostQuantumReport(
	host: string,
): Promise<PostQuantumResult> {
	const cached = readCache(host);
	if (cached) return { kind: 'ok', report: cached };

	const pending = inflight.get(host);
	if (pending) return pending;

	sweepBuckets();
	const ip = ipFromHeaders(await headers());
	const limit = consumeToken(`post-quantum:${ip}`, { capacity: 10, refillPerSecond: 0.2 });
	if (!limit.allowed) {
		return { kind: 'error', reason: 'rate-limited', retryAfterMs: limit.retryAfterMs };
	}

	const promise = scan(host).finally(() => inflight.delete(host));
	inflight.set(host, promise);
	return promise;
});
