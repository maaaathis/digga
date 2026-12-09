// Scoring rubric adapted from github.com/rauchg/ismywebsitepostquantum
// Copyright (c) 2026 Guillermo Rauch, MIT License

import type { ChainCert, PostQuantumProbe } from '@/lib/post-quantum/probe';

export type CheckStatus = 'pass' | 'info' | 'warn' | 'fail';
export type PillarStatus = 'post-quantum' | 'interim' | 'classical' | 'weak';

export type Check = { label: string; value: string; status: CheckStatus; mono?: boolean };

export type Pillar = {
	score: number;
	max: number;
	status: PillarStatus;
	label: string;
	summary: string;
	checks: Check[];
};

export type Grade = 'A+' | 'A' | 'A-' | 'B+' | 'B' | 'C' | 'D' | 'F';

export type Recommendation = { priority: 'now' | 'next' | 'good'; title: string; detail: string };

export type P256CaNotice = {
	subject: string;
	role: 'intermediate' | 'root';
	daysUntilCutoff: number;
	cutoffPassed: boolean;
};

export type PostQuantumReport = {
	host: string;
	address: string;
	scannedAt: string;
	durationMs: number;
	score: number;
	grade: Grade;
	verdict: string;
	summary: string;
	keyExchange: { name: string; hex: string; postQuantum: boolean } | null;
	traffic: Pillar;
	certificates: Pillar;
	p256Ca: P256CaNotice | null;
	recommendations: Recommendation[];
	chain: ChainCert[];
	cacheable: boolean;
};

// Chrome and Apple stop trusting ECDSA P-256 CA keys on this date.
const P256_CA_CUTOFF_MS = Date.UTC(2027, 2, 15);
const DAY_MS = 86_400_000;

type CertTier = 'post-quantum' | 'interim' | 'rsa-2048' | 'non-cnsa-ecc' | 'weak';

const TIER_RANK: Record<CertTier, number> = {
	'weak': 0,
	'non-cnsa-ecc': 1,
	'rsa-2048': 2,
	'interim': 3,
	'post-quantum': 4,
};

function tierOf(cert: ChainCert): CertTier {
	const { keyType, keyBits, curve, keyPostQuantum, signatureWeak } = cert.crypto;
	if (signatureWeak) return 'weak';
	if (keyPostQuantum) return 'post-quantum';
	if (keyType === 'ECDSA') {
		if (curve === 'P-384' || curve === 'P-521') return 'interim';
		if (curve === 'P-256' || curve === 'secp256k1') return 'non-cnsa-ecc';
	}
	if (keyType === 'Ed25519' || keyType === 'Ed448') return 'non-cnsa-ecc';
	if (keyType === 'RSA') {
		if ((keyBits ?? 0) >= 3072) return 'interim';
		if ((keyBits ?? 0) >= 2048) return 'rsa-2048';
	}
	return 'weak';
}

function isP256(cert: ChainCert): boolean {
	return cert.crypto.keyType === 'ECDSA' && cert.crypto.curve === 'P-256';
}

function countdown(days: number): string {
	if (days > 1) return `in ${days} days`;
	if (days === 1) return 'tomorrow';
	if (days === 0) return 'today';
	return days === -1 ? '1 day ago' : `${-days} days ago`;
}

function gradeFor(score: number): Grade {
	if (score >= 97) return 'A+';
	if (score >= 88) return 'A';
	if (score >= 82) return 'A-';
	if (score >= 75) return 'B+';
	if (score >= 65) return 'B';
	if (score >= 50) return 'C';
	if (score >= 35) return 'D';
	return 'F';
}

const MLKEM_FIX =
	'Enable X25519MLKEM768 at your CDN, load balancer or TLS library. OpenSSL 3.5+ and Go 1.24+ turn it on by default.';

function scoreTraffic(probe: PostQuantumProbe): Pillar {
	const kx = probe.keyExchange;
	const group = kx.group;
	const legacyEnabled = probe.minTlsVersion === 'TLSv1.0' || probe.minTlsVersion === 'TLSv1.1';

	let kxScore = 0;
	let status: PillarStatus = 'weak';
	let label = 'No forward secrecy';
	let summary = 'The connection has neither forward secrecy nor post-quantum key exchange.';

	switch (group?.category) {
		case 'pq-hybrid':
		case 'pq-pure':
			kxScore = 45;
			status = 'post-quantum';
			label = 'Post-quantum';
			summary = `Browsers that support ${group.name} get post-quantum key exchange, so traffic recorded today stays safe from future quantum decryption.`;
			break;
		case 'pq-draft':
			kxScore = 30;
			status = 'interim';
			label = 'Pre-standard Kyber';
			summary =
				'The server negotiates the pre-standard Kyber draft instead of standardized ML-KEM. Update the TLS stack.';
			break;
		case 'classical-interim':
			kxScore = 18;
			status = 'interim';
			label = 'Classical, larger curve';
			summary = `Classical ${group.name} key exchange without ML-KEM. Traffic recorded today could be decrypted later.`;
			break;
		case 'classical-256':
			status = 'classical';
			label = 'Classical';
			summary = `Classical ${group.name} key exchange without ML-KEM. Traffic recorded today could be decrypted later.`;
			break;
		default:
			if (kx.forwardSecrecy) {
				status = 'classical';
				label = 'Classical';
				summary = 'Classical forward secrecy, no post-quantum key exchange negotiated.';
			}
	}

	let protoScore = 0;
	if (kx.tlsVersion === 'TLSv1.3') protoScore = legacyEnabled ? 5 : 15;
	else if (kx.tlsVersion === 'TLSv1.2' && kx.forwardSecrecy) protoScore = legacyEnabled ? 0 : 8;

	const pq = group?.category === 'pq-hybrid' || group?.category === 'pq-pure';

	return {
		score: kxScore + protoScore,
		max: 60,
		status,
		label,
		summary,
		checks: [
			{
				label: 'Key exchange',
				value: group ? `${group.name} (${group.hex})` : 'Classical',
				mono: true,
				status: pq
					? 'pass'
					: group?.category === 'pq-draft' || group?.category === 'classical-interim'
						? 'warn'
						: 'fail',
			},
			{
				label: 'Protocol',
				value: kx.tlsVersion,
				mono: true,
				status:
					kx.tlsVersion === 'TLSv1.3' ? 'pass' : kx.tlsVersion === 'TLSv1.2' ? 'warn' : 'fail',
			},
			{
				label: 'Minimum version',
				value:
					probe.minTlsVersion === 'inconclusive'
						? 'Inconclusive'
						: legacyEnabled
							? `${probe.minTlsVersion} (deprecated)`
							: probe.minTlsVersion,
				mono: probe.minTlsVersion !== 'inconclusive',
				status: probe.minTlsVersion === 'inconclusive' ? 'info' : legacyEnabled ? 'fail' : 'pass',
			},
			{
				label: 'Cipher',
				value: kx.cipherSuite,
				mono: true,
				status: kx.cipherBits >= 256 ? 'pass' : kx.cipherBits >= 128 ? 'info' : 'fail',
			},
			{
				label: 'Static RSA on TLS 1.2',
				value:
					probe.staticRsa === 'accepted'
						? 'Accepted'
						: probe.staticRsa === 'rejected'
							? 'Disabled'
							: 'Inconclusive',
				status:
					probe.staticRsa === 'accepted'
						? 'warn'
						: probe.staticRsa === 'rejected'
							? 'pass'
							: 'info',
			},
		],
	};
}

type CertScoring = {
	pillar: Pillar;
	tier: CertTier | null;
	weakIntermediate: ChainCert | null;
	p256Ca: P256CaNotice | null;
};

function scoreCertificates(probe: PostQuantumProbe, now: Date): CertScoring {
	const certs = probe.certificates;
	if (!certs.available || certs.chain.length === 0) {
		return {
			pillar: {
				score: 0,
				max: 40,
				status: 'weak',
				label: 'Unavailable',
				summary: certs.available
					? 'The server did not present a certificate.'
					: `The certificate chain could not be inspected (${certs.error}).`,
				checks: [{ label: 'Certificate', value: 'Not available', status: 'fail' }],
			},
			tier: null,
			weakIntermediate: null,
			p256Ca: null,
		};
	}

	const [leaf] = certs.chain;
	const intermediates = certs.chain.filter(cert => cert.role === 'intermediate');
	const root = certs.chain.find(cert => cert.role === 'root');
	const p256CaCert = [...intermediates, ...(root ? [root] : [])].find(isP256) ?? null;

	const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
	const daysUntilCutoff = Math.round((P256_CA_CUTOFF_MS - todayMs) / DAY_MS);
	const p256Ca: P256CaNotice | null = p256CaCert
		? {
				subject: p256CaCert.subject,
				role: p256CaCert.role === 'root' ? 'root' : 'intermediate',
				daysUntilCutoff,
				cutoffPassed: daysUntilCutoff <= 0,
			}
		: null;

	// Authentication is only as strong as the weakest non-root key in the chain.
	const nonRoot = [leaf, ...intermediates];
	const tiers = nonRoot.map(tierOf);
	const tier = tiers.reduce((worst, current) =>
		TIER_RANK[current] < TIER_RANK[worst] ? current : worst,
	);
	const weakIntermediate =
		TIER_RANK[tier] < TIER_RANK[tiers[0]]
			? (intermediates.find(cert => tierOf(cert) === tier) ?? null)
			: null;

	let keyScore = 0;
	let lifetimeScore = 0;
	let status: PillarStatus = 'weak';
	let label: string;
	let summary: string;

	if (!certs.authorized || leaf.expired || tier === 'weak') {
		keyScore = certs.authorized && !leaf.expired ? 4 : 0;
		label = !certs.authorized ? 'Untrusted' : leaf.expired ? 'Expired' : 'Weak cryptography';
		summary = !certs.authorized
			? `The chain failed validation (${certs.authorizationError ?? 'untrusted'}).`
			: leaf.expired
				? 'The certificate is expired.'
				: 'The chain uses weak parameters such as RSA below 2048 bits or SHA-1.';
	} else if (p256Ca) {
		label = p256Ca.cutoffPassed ? 'P-256 CA distrusted' : 'P-256 CA losing trust';
		summary = `The chain includes an ECDSA P-256 ${p256Ca.role} CA (${p256Ca.subject}). Chrome and Apple stop trusting P-256 CA keys on March 15, 2027 (${countdown(daysUntilCutoff)}).`;
	} else if (
		tier === 'post-quantum' &&
		nonRoot.every(cert => cert.crypto.keyPostQuantum && cert.crypto.signaturePostQuantum)
	) {
		keyScore = 28;
		lifetimeScore = 12;
		status = 'post-quantum';
		label = 'Post-quantum';
		summary = 'The whole chain uses standardized post-quantum signatures (ML-DSA or SLH-DSA).';
	} else {
		if (tier === 'interim' || tier === 'post-quantum') {
			keyScore = 24;
			status = 'interim';
			label = 'Strong classical';
			summary =
				'P-384, P-521 or RSA-3072+ across the chain, in line with NSA interim guidance until post-quantum certificates reach the public web.';
		} else if (tier === 'rsa-2048') {
			keyScore = 18;
			status = 'interim';
			label = 'RSA-2048';
			summary =
				'RSA-2048 is the most common certificate today. NSA guidance prefers RSA-3072 or P-384.';
		} else {
			keyScore = 2;
			status = 'classical';
			label = weakIntermediate ? 'Weak intermediate' : `Classical ${leaf.crypto.keyLabel}`;
			summary = weakIntermediate
				? `The leaf uses ${leaf.crypto.keyLabel}, but the intermediate ${weakIntermediate.subject} uses ${weakIntermediate.crypto.keyLabel}.`
				: 'Curves other than P-384 and P-521 (and EdDSA) are outside the NSA interim list. Chrome and Apple encourage moving leaf keys off P-256.';
		}

		if (leaf.lifetimeDays <= 100) lifetimeScore = 12;
		else if (leaf.lifetimeDays <= 200) lifetimeScore = 8;
		else if (leaf.lifetimeDays <= 400) lifetimeScore = 4;
	}

	const leafTier = tierOf(leaf);
	const checks: Check[] = [
		{
			label: 'Leaf key',
			value: leaf.crypto.keyLabel,
			mono: true,
			status:
				leafTier === 'post-quantum' || leafTier === 'interim'
					? 'pass'
					: leafTier === 'weak'
						? 'fail'
						: 'warn',
		},
		{
			label: 'Leaf signature',
			value: leaf.crypto.signatureAlgorithm,
			mono: true,
			status: leaf.crypto.signaturePostQuantum
				? 'pass'
				: leaf.crypto.signatureWeak
					? 'fail'
					: 'info',
		},
	];
	if (p256Ca) {
		checks.push({
			label: p256Ca.role === 'root' ? 'Root CA' : 'Intermediate CA',
			value: `ECDSA P-256, distrust ${countdown(daysUntilCutoff)}`,
			status: 'fail',
		});
	} else if (weakIntermediate) {
		checks.push({
			label: 'Weakest intermediate',
			value: weakIntermediate.crypto.keyLabel,
			mono: true,
			status: 'warn',
		});
	}
	checks.push(
		{
			label: 'Lifetime',
			value: `${leaf.lifetimeDays} days`,
			status: leaf.expired
				? 'fail'
				: leaf.lifetimeDays <= 100
					? 'pass'
					: leaf.lifetimeDays <= 200
						? 'info'
						: 'warn',
		},
		{
			label: 'Chain trust',
			value: certs.authorized ? `Valid (${certs.chain.length} certificates)` : 'Untrusted',
			status: certs.authorized ? 'pass' : 'fail',
		},
	);

	return {
		pillar: { score: keyScore + lifetimeScore, max: 40, status, label, summary, checks },
		tier: !certs.authorized || leaf.expired ? 'weak' : tier,
		weakIntermediate,
		p256Ca,
	};
}

export function scorePostQuantum(probe: PostQuantumProbe, now = new Date()): PostQuantumReport {
	const kx = probe.keyExchange;
	const traffic = scoreTraffic(probe);
	const { pillar: certificates, tier, weakIntermediate, p256Ca } = scoreCertificates(probe, now);
	const leaf = probe.certificates.available ? probe.certificates.chain[0] : undefined;
	const legacyEnabled = probe.minTlsVersion === 'TLSv1.0' || probe.minTlsVersion === 'TLSv1.1';
	const pqTraffic = traffic.status === 'post-quantum';

	const score = Math.max(0, Math.min(100, traffic.score + certificates.score));
	const grade = p256Ca?.cutoffPassed ? 'F' : gradeFor(score);

	let verdict: string;
	let summary: string;
	if (pqTraffic && certificates.status === 'post-quantum') {
		verdict = 'Fully post-quantum';
		summary =
			'Both key exchange and certificate authentication use standardized post-quantum cryptography.';
	} else if (pqTraffic && p256Ca) {
		verdict = 'Post-quantum traffic, P-256 CA at risk';
		summary = `Traffic is post-quantum, but the chain includes an ECDSA P-256 CA that Chrome and Apple distrust on March 15, 2027 (${countdown(p256Ca.daysUntilCutoff)}).`;
	} else if (pqTraffic) {
		verdict = 'Post-quantum traffic';
		summary =
			'Key exchange is post-quantum, which is the most important step on the web today. Post-quantum certificates are not available on the public web yet.';
	} else if (kx.group?.category === 'pq-draft') {
		verdict = 'Pre-standard post-quantum';
		summary = 'The server negotiates the old Kyber draft instead of standardized ML-KEM.';
	} else if (kx.tlsVersion === 'TLSv1.3') {
		verdict = 'Not post-quantum yet';
		summary = `TLS 1.3 with classical key exchange only. ${MLKEM_FIX}`;
	} else {
		verdict = 'Legacy TLS';
		summary = 'The server does not negotiate TLS 1.3, which post-quantum key exchange requires.';
	}

	const recommendations: Recommendation[] = [];
	if (kx.tlsVersion !== 'TLSv1.3') {
		recommendations.push({
			priority: 'now',
			title: 'Upgrade to TLS 1.3',
			detail: `The server negotiated ${kx.tlsVersion}. Hybrid ML-KEM key exchange requires TLS 1.3.`,
		});
	}
	if (!pqTraffic) {
		recommendations.push({
			priority: 'now',
			title: 'Enable X25519MLKEM768',
			detail: `${MLKEM_FIX} Every current major browser already offers it.`,
		});
	} else {
		recommendations.push({
			priority: 'good',
			title: 'Key exchange is post-quantum',
			detail: `Current browsers negotiate ${kx.group?.name} with this server.`,
		});
	}
	if (legacyEnabled) {
		recommendations.push({
			priority: 'now',
			title: `Disable ${probe.minTlsVersion}`,
			detail: 'TLS 1.0 and 1.1 are deprecated (RFC 8996). Enforce TLS 1.2 as the minimum.',
		});
	}
	if (probe.staticRsa === 'accepted') {
		recommendations.push({
			priority: 'next',
			title: 'Disable static RSA key exchange',
			detail: `TLS 1.2 still accepts ${probe.staticRsaCipher ?? 'TLS_RSA_WITH_*'}, which has no forward secrecy.`,
		});
	}
	if (leaf && probe.certificates.available) {
		if (!probe.certificates.authorized) {
			recommendations.push({
				priority: 'now',
				title: 'Fix the certificate chain',
				detail: 'Serve a complete chain that validates against a trusted root.',
			});
		} else if (leaf.expired) {
			recommendations.push({
				priority: 'now',
				title: 'Renew the certificate',
				detail: 'Browsers reject expired certificates.',
			});
		} else if (tier === 'weak') {
			recommendations.push({
				priority: 'now',
				title: 'Replace weak certificate cryptography',
				detail: 'Reissue with P-384 or RSA-3072+ and a SHA-256 or better signature.',
			});
		} else if (p256Ca) {
			recommendations.push({
				priority: 'now',
				title: p256Ca.cutoffPassed
					? 'Replace the distrusted P-256 CA'
					: 'Move off the P-256 CA before March 15, 2027',
				detail: `The chain goes through ${p256Ca.subject}. Reissue under a CA with a P-384 or RSA-3072+ key${isP256(leaf) ? ' and move the leaf key off P-256 too' : ''}.`,
			});
		} else if (tier === 'non-cnsa-ecc') {
			recommendations.push({
				priority: 'next',
				title: 'Use a P-384 or RSA-3072 certificate',
				detail: weakIntermediate
					? `Pick a chain whose intermediate is also P-384 or RSA-3072+, not ${weakIntermediate.crypto.keyLabel}.`
					: 'Chrome, Apple and the NSA all encourage moving leaf keys off P-256.',
			});
		} else if (tier === 'rsa-2048') {
			recommendations.push({
				priority: 'next',
				title: 'Consider RSA-3072 or P-384',
				detail:
					'Keep issuance automated so you can switch to Merkle Tree Certificates once browsers support them.',
			});
		}
		if (probe.certificates.authorized && !leaf.expired && leaf.lifetimeDays > 200) {
			recommendations.push({
				priority: 'next',
				title: 'Shorten the certificate lifetime',
				detail: `The certificate is valid for ${leaf.lifetimeDays} days. The CA/Browser Forum limit drops to 100 days in March 2027.`,
			});
		}
	}

	const order = { now: 0, next: 1, good: 2 } as const;
	recommendations.sort((a, b) => order[a.priority] - order[b.priority]);

	return {
		host: probe.host,
		address: probe.address,
		scannedAt: probe.scannedAt,
		durationMs: probe.durationMs,
		score,
		grade,
		verdict,
		summary,
		keyExchange: kx.group
			? {
					name: kx.group.name,
					hex: kx.group.hex,
					postQuantum: kx.group.category === 'pq-hybrid' || kx.group.category === 'pq-pure',
				}
			: null,
		traffic,
		certificates,
		p256Ca,
		recommendations,
		chain: probe.certificates.available ? probe.certificates.chain : [],
		cacheable: probe.certificates.available && probe.minTlsVersion !== 'inconclusive',
	};
}
