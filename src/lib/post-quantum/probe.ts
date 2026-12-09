// Adapted from github.com/rauchg/ismywebsitepostquantum
// Copyright (c) 2026 Guillermo Rauch, MIT License
import 'server-only';

import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

import { type CertCrypto, parseCertCrypto } from '@/lib/post-quantum/asn1';

export type GroupCategory =
	'pq-hybrid' | 'pq-pure' | 'pq-draft' | 'classical-interim' | 'classical-256' | 'unknown';

export type NamedGroup = { id: number; hex: string; name: string; category: GroupCategory };

function hex(id: number): string {
	return `0x${id.toString(16).padStart(4, '0')}`;
}

function group(id: number, name: string, category: GroupCategory): [number, NamedGroup] {
	return [id, { id, hex: hex(id), name, category }];
}

const NAMED_GROUPS = new Map<number, NamedGroup>([
	group(0x11ec, 'X25519MLKEM768', 'pq-hybrid'),
	group(0x11eb, 'SecP256r1MLKEM768', 'pq-hybrid'),
	group(0x11ed, 'SecP384r1MLKEM1024', 'pq-hybrid'),
	group(0x0202, 'MLKEM1024', 'pq-pure'),
	group(0x0201, 'MLKEM768', 'pq-pure'),
	group(0x0200, 'MLKEM512', 'pq-pure'),
	group(0x6399, 'X25519Kyber768Draft00', 'pq-draft'),
	group(0x001d, 'X25519', 'classical-256'),
	group(0x0017, 'P-256', 'classical-256'),
	group(0x0018, 'P-384', 'classical-interim'),
	group(0x0019, 'P-521', 'classical-interim'),
]);

type CipherInfo = { name: string; bits: number; forwardSecrecy: boolean };

const CIPHERS = new Map<number, CipherInfo>([
	[0x1301, { name: 'TLS_AES_128_GCM_SHA256', bits: 128, forwardSecrecy: true }],
	[0x1302, { name: 'TLS_AES_256_GCM_SHA384', bits: 256, forwardSecrecy: true }],
	[0x1303, { name: 'TLS_CHACHA20_POLY1305_SHA256', bits: 256, forwardSecrecy: true }],
	[0xc02b, { name: 'ECDHE-ECDSA-AES128-GCM-SHA256', bits: 128, forwardSecrecy: true }],
	[0xc02c, { name: 'ECDHE-ECDSA-AES256-GCM-SHA384', bits: 256, forwardSecrecy: true }],
	[0xc02f, { name: 'ECDHE-RSA-AES128-GCM-SHA256', bits: 128, forwardSecrecy: true }],
	[0xc030, { name: 'ECDHE-RSA-AES256-GCM-SHA384', bits: 256, forwardSecrecy: true }],
	[0xcca8, { name: 'ECDHE-RSA-CHACHA20-POLY1305', bits: 256, forwardSecrecy: true }],
	[0xcca9, { name: 'ECDHE-ECDSA-CHACHA20-POLY1305', bits: 256, forwardSecrecy: true }],
	[0xc013, { name: 'ECDHE-RSA-AES128-SHA', bits: 128, forwardSecrecy: true }],
	[0xc014, { name: 'ECDHE-RSA-AES256-SHA', bits: 256, forwardSecrecy: true }],
	[0xc009, { name: 'ECDHE-ECDSA-AES128-SHA', bits: 128, forwardSecrecy: true }],
	[0xc00a, { name: 'ECDHE-ECDSA-AES256-SHA', bits: 256, forwardSecrecy: true }],
	[0x009c, { name: 'RSA-AES128-GCM-SHA256', bits: 128, forwardSecrecy: false }],
	[0x009d, { name: 'RSA-AES256-GCM-SHA384', bits: 256, forwardSecrecy: false }],
	[0x002f, { name: 'RSA-AES128-SHA', bits: 128, forwardSecrecy: false }],
	[0x0035, { name: 'RSA-AES256-SHA', bits: 256, forwardSecrecy: false }],
	[0x000a, { name: 'RSA-3DES-EDE-CBC-SHA', bits: 112, forwardSecrecy: false }],
]);

const MODERN_CIPHERS = [
	0x1302, 0x1303, 0x1301, 0xc02c, 0xc030, 0xcca9, 0xcca8, 0xc02b, 0xc02f, 0x009d, 0x009c,
];
const LEGACY_CIPHERS = [
	0xc02f, 0xc030, 0xc02b, 0xc02c, 0xc013, 0xc014, 0xc009, 0xc00a, 0x009d, 0x009c, 0x0035, 0x002f,
	0x000a,
];
const STATIC_RSA_CIPHERS = [0x009d, 0x009c, 0x0035, 0x002f, 0x000a];

const PQ_GROUPS = [0x11ec, 0x11eb, 0x11ed, 0x0202, 0x0201, 0x0200, 0x6399];
const CLASSICAL_GROUPS = [0x001d, 0x0017, 0x0018, 0x0019];

const SIG_ALGS = [
	0x0403, 0x0804, 0x0401, 0x0503, 0x0805, 0x0501, 0x0603, 0x0806, 0x0601, 0x0809, 0x080a, 0x080b,
	0x0807, 0x0808,
];
const PQ_SIG_ALGS = [0x0904, 0x0905, 0x0906];

const HRR_RANDOM = Buffer.from(
	'cf21ad74e59a6111be1d8c021e65b891c2a211167abb8c5e079e09e2c8a8339c',
	'hex',
);

const PORT = 443;
const HANDSHAKE_TIMEOUT_MS = 6000;
const VERSION_PROBE_TIMEOUT_MS = 2500;

let keyMaterial: { x25519: Buffer; hybrid: Buffer } | null = null;

// Generated once per process: the server never completes the handshake, so the
// same client shares can be reused for every probe.
function probeKeys() {
	if (keyMaterial) return keyMaterial;
	const { publicKey } = crypto.generateKeyPairSync('x25519');
	const spki = publicKey.export({ format: 'der', type: 'spki' });
	const x25519 = Buffer.from(spki.subarray(spki.length - 32));
	const { publicKey: mlkem } = ml_kem768.keygen();
	keyMaterial = { x25519, hybrid: Buffer.concat([Buffer.from(mlkem), x25519]) };
	return keyMaterial;
}

function u16(value: number): Buffer {
	const buf = Buffer.alloc(2);
	buf.writeUInt16BE(value);
	return buf;
}

function u16List(values: number[]): Buffer {
	return Buffer.concat(values.map(u16));
}

function withLength(body: Buffer): Buffer {
	return Buffer.concat([u16(body.length), body]);
}

function extension(type: number, body: Buffer): Buffer {
	return Buffer.concat([u16(type), withLength(body)]);
}

function sniExtension(host: string): Buffer {
	const name = Buffer.from(host, 'ascii');
	return extension(0x0000, withLength(Buffer.concat([Buffer.from([0]), withLength(name)])));
}

function record(
	version: number,
	extensions: Buffer[],
	ciphers: number[],
	sessionId: boolean,
): Buffer {
	const hello = Buffer.concat([
		u16(version),
		crypto.randomBytes(32),
		sessionId ? Buffer.concat([Buffer.from([32]), crypto.randomBytes(32)]) : Buffer.from([0]),
		withLength(u16List(ciphers)),
		Buffer.from([0x01, 0x00]),
		withLength(Buffer.concat(extensions)),
	]);
	const length = Buffer.from([
		0x01,
		hello.length >> 16,
		(hello.length >> 8) & 0xff,
		hello.length & 0xff,
	]);
	const handshake = Buffer.concat([length, hello]);
	return Buffer.concat([Buffer.from([0x16, 0x03, 0x01]), withLength(handshake)]);
}

function modernClientHello(host: string, offerPq: boolean): Buffer {
	const { x25519, hybrid } = probeKeys();
	const groups = offerPq ? [...PQ_GROUPS, ...CLASSICAL_GROUPS] : CLASSICAL_GROUPS;
	const shares = [
		...(offerPq ? [Buffer.concat([u16(0x11ec), withLength(hybrid)])] : []),
		Buffer.concat([u16(0x001d), withLength(x25519)]),
	];
	const alpn = Buffer.concat([
		Buffer.from([2]),
		Buffer.from('h2'),
		Buffer.from([8]),
		Buffer.from('http/1.1'),
	]);

	return record(
		0x0303,
		[
			sniExtension(host),
			extension(0x002b, Buffer.from([0x04, 0x03, 0x04, 0x03, 0x03])),
			extension(0x000a, withLength(u16List(groups))),
			extension(0x000d, withLength(u16List([...SIG_ALGS, ...PQ_SIG_ALGS]))),
			extension(0x000b, Buffer.from([0x01, 0x00])),
			extension(0x0010, withLength(alpn)),
			extension(0x002d, Buffer.from([0x01, 0x01])),
			extension(0x0033, withLength(Buffer.concat(shares))),
		],
		MODERN_CIPHERS,
		true,
	);
}

function legacyClientHello(host: string, minor: 1 | 2 | 3, ciphers: number[]): Buffer {
	const extensions = [
		sniExtension(host),
		extension(0x000a, withLength(u16List([0x0017, 0x0018, 0x0019, 0x001d]))),
		extension(0x000b, Buffer.from([0x01, 0x00])),
	];
	if (minor === 3) {
		extensions.push(extension(0x000d, withLength(u16List([...SIG_ALGS, 0x0201, 0x0203]))));
	}
	return record(0x0300 | minor, extensions, ciphers, false);
}

export type TlsVersion = 'TLSv1.0' | 'TLSv1.1' | 'TLSv1.2' | 'TLSv1.3';

const VERSION_NAMES: Record<number, TlsVersion> = {
	0x0301: 'TLSv1.0',
	0x0302: 'TLSv1.1',
	0x0303: 'TLSv1.2',
	0x0304: 'TLSv1.3',
};

export type ServerHello = {
	tlsVersion: string;
	cipherSuite: string;
	cipherBits: number;
	forwardSecrecy: boolean;
	group: NamedGroup | null;
	helloRetryRequest: boolean;
};

type ParseResult = ServerHello | 'need-more' | { alert: number };

function parseServerHello(buf: Buffer): ParseResult {
	const chunks: Buffer[] = [];
	let offset = 0;
	while (offset + 5 <= buf.length) {
		const type = buf[offset];
		const length = buf.readUInt16BE(offset + 3);
		if (offset + 5 + length > buf.length) return 'need-more';
		const payload = buf.subarray(offset + 5, offset + 5 + length);
		offset += 5 + length;
		if (type === 0x15) return { alert: payload[1] ?? 0 };
		if (type !== 0x16) continue;
		chunks.push(payload);

		const hs = Buffer.concat(chunks);
		if (hs.length < 4) continue;
		const hsLength = (hs[1] << 16) | (hs[2] << 8) | hs[3];
		if (hs[0] !== 0x02 || hs.length < 4 + hsLength) continue;

		const body = hs.subarray(4, 4 + hsLength);
		let p = 0;
		let version = body.readUInt16BE(p);
		p += 2;
		const helloRetryRequest = body.subarray(p, p + 32).equals(HRR_RANDOM);
		p += 32;
		p += 1 + body[p];
		const cipherId = body.readUInt16BE(p);
		p += 3;

		let groupId: number | null = null;
		if (p + 2 <= body.length) {
			const extEnd = Math.min(p + 2 + body.readUInt16BE(p), body.length);
			p += 2;
			while (p + 4 <= extEnd) {
				const extType = body.readUInt16BE(p);
				const extLength = body.readUInt16BE(p + 2);
				const data = body.subarray(p + 4, p + 4 + extLength);
				p += 4 + extLength;
				if (extType === 0x002b && data.length >= 2) version = data.readUInt16BE(0);
				if (extType === 0x0033 && data.length >= 2) groupId = data.readUInt16BE(0);
			}
		}

		const tlsVersion = VERSION_NAMES[version] ?? hex(version);
		const cipher = CIPHERS.get(cipherId);
		return {
			tlsVersion,
			cipherSuite: cipher?.name ?? hex(cipherId),
			cipherBits: cipher?.bits ?? 128,
			forwardSecrecy: tlsVersion === 'TLSv1.3' || (cipher?.forwardSecrecy ?? false),
			group:
				groupId === null
					? null
					: (NAMED_GROUPS.get(groupId) ?? {
							id: groupId,
							hex: hex(groupId),
							name: `Group ${hex(groupId)}`,
							category: 'unknown',
						}),
			helloRetryRequest,
		};
	}
	return 'need-more';
}

export class TlsAlertError extends Error {
	constructor(readonly alert: number) {
		super(`TLS alert ${alert}`);
		this.name = 'TlsAlertError';
	}
}

function sendHello(ip: string, hello: Buffer, timeoutMs: number): Promise<ServerHello> {
	return new Promise((resolve, reject) => {
		const socket = net.connect({ host: ip, port: PORT });
		let buffer = Buffer.alloc(0);
		let settled = false;
		let connected = false;

		const finish = (error: Error | null, result?: ServerHello) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			socket.destroy();
			if (error) reject(error);
			else resolve(result!);
		};

		const timer = setTimeout(() => {
			const error = new Error('Handshake timed out') as NodeJS.ErrnoException;
			error.code = 'ETIMEDOUT';
			finish(error);
		}, timeoutMs);

		socket.on('connect', () => {
			connected = true;
			socket.write(hello);
		});
		socket.on('data', (chunk: Buffer) => {
			buffer = Buffer.concat([buffer, chunk]);
			const parsed = parseServerHello(buffer);
			if (parsed === 'need-more') {
				if (buffer.length > 65_536) finish(new Error('Oversized ServerHello'));
				return;
			}
			if ('alert' in parsed) finish(new TlsAlertError(parsed.alert));
			else finish(null, parsed);
		});
		socket.on('error', (error: NodeJS.ErrnoException) => {
			if (connected && (error.code === 'ECONNRESET' || error.code === 'EPIPE')) {
				finish(new TlsAlertError(-1));
			} else {
				finish(error);
			}
		});
		socket.on('close', () => finish(connected ? new TlsAlertError(-1) : new Error('Closed')));
	});
}

export type TriState = 'accepted' | 'rejected' | 'inconclusive';

async function probeVersion(
	ip: string,
	hello: Buffer,
	expected: TlsVersion,
): Promise<{ state: TriState; hello?: ServerHello }> {
	try {
		const result = await sendHello(ip, hello, VERSION_PROBE_TIMEOUT_MS);
		return result.tlsVersion === expected
			? { state: 'accepted', hello: result }
			: { state: 'rejected' };
	} catch (error) {
		return { state: error instanceof TlsAlertError ? 'rejected' : 'inconclusive' };
	}
}

export type ProbeMethod = 'pq' | 'classical' | 'legacy';

async function probeKeyExchange(
	ip: string,
	host: string,
): Promise<ServerHello & { method: ProbeMethod }> {
	try {
		return {
			...(await sendHello(ip, modernClientHello(host, true), HANDSHAKE_TIMEOUT_MS)),
			method: 'pq',
		};
	} catch (error) {
		if (!(error instanceof TlsAlertError)) {
			// Retry once on a transient failure instead of silently downgrading.
			return {
				...(await sendHello(ip, modernClientHello(host, true), HANDSHAKE_TIMEOUT_MS)),
				method: 'pq',
			};
		}
	}
	try {
		return {
			...(await sendHello(ip, modernClientHello(host, false), HANDSHAKE_TIMEOUT_MS)),
			method: 'classical',
		};
	} catch (error) {
		if (!(error instanceof TlsAlertError)) throw error;
		for (const [minor, version] of [
			[2, 'TLSv1.1'],
			[1, 'TLSv1.0'],
		] as const) {
			const legacy = await probeVersion(
				ip,
				legacyClientHello(host, minor, LEGACY_CIPHERS),
				version,
			);
			if (legacy.hello) return { ...legacy.hello, method: 'legacy' };
		}
		throw error;
	}
}

export type ChainCert = {
	role: 'leaf' | 'intermediate' | 'root';
	subject: string;
	issuer: string;
	validFrom: string;
	validTo: string;
	lifetimeDays: number;
	expired: boolean;
	fingerprint256: string;
	crypto: CertCrypto;
};

export type ChainResult =
	| { available: true; authorized: boolean; authorizationError: string | null; chain: ChainCert[] }
	| { available: false; error: string };

const DAY_MS = 86_400_000;

function describe(field: tls.PeerCertificate['subject'] | undefined): string {
	const entry = (field ?? {}) as unknown as Record<string, string | string[] | undefined>;
	const pick = (key: string) => (Array.isArray(entry[key]) ? entry[key][0] : entry[key]);
	const cn = pick('CN');
	const org = pick('O');
	if (cn && org && cn !== org) return `${cn} (${org})`;
	return cn || org || 'Unknown';
}

function readChain(peer: tls.DetailedPeerCertificate): ChainCert[] {
	const chain: ChainCert[] = [];
	const seen = new Set<string>();
	let current: tls.DetailedPeerCertificate | undefined = peer;
	const now = Date.now();

	while (current?.raw?.length && chain.length < 8) {
		if (seen.has(current.fingerprint256)) break;
		seen.add(current.fingerprint256);

		const from = new Date(current.valid_from).getTime();
		const to = new Date(current.valid_to).getTime();
		const subject = describe(current.subject);
		const selfSigned = current.issuerCertificate?.fingerprint256 === current.fingerprint256;
		// Cross-signed roots act as trust anchors, not as leaf-signing intermediates.
		const crossSignedRoot = chain.length > 0 && !selfSigned && /\broot\b/i.test(subject);

		chain.push({
			role: chain.length === 0 ? 'leaf' : selfSigned || crossSignedRoot ? 'root' : 'intermediate',
			subject,
			issuer: describe(current.issuer),
			validFrom: new Date(from).toISOString(),
			validTo: new Date(to).toISOString(),
			lifetimeDays: Math.max(1, Math.round((to - from) / DAY_MS)),
			expired: now > to || now < from,
			fingerprint256: current.fingerprint256,
			crypto: parseCertCrypto(current.raw),
		});

		if (selfSigned) break;
		current = current.issuerCertificate;
	}
	return chain;
}

function probeChain(ip: string, host: string): Promise<ChainResult> {
	return new Promise(resolve => {
		let settled = false;
		const finish = (result: ChainResult) => {
			if (settled) return;
			settled = true;
			socket.destroy();
			resolve(result);
		};

		const socket = tls.connect({
			host: ip,
			port: PORT,
			servername: host,
			rejectUnauthorized: false,
			ALPNProtocols: ['h2', 'http/1.1'],
		});
		socket.setTimeout(HANDSHAKE_TIMEOUT_MS);

		socket.on('secureConnect', () => {
			try {
				finish({
					available: true,
					authorized: socket.authorized,
					authorizationError: socket.authorizationError ? String(socket.authorizationError) : null,
					chain: readChain(socket.getPeerCertificate(true)),
				});
			} catch {
				finish({ available: false, error: 'The certificate chain could not be parsed.' });
			}
		});
		socket.on('timeout', () =>
			finish({ available: false, error: 'Certificate handshake timed out.' }),
		);
		socket.on('error', error => finish({ available: false, error: error.message }));
	});
}

export type MinTlsVersion = TlsVersion | 'inconclusive';

export type PostQuantumProbe = {
	host: string;
	address: string;
	scannedAt: string;
	durationMs: number;
	keyExchange: ServerHello & { method: ProbeMethod };
	minTlsVersion: MinTlsVersion;
	staticRsa: TriState;
	staticRsaCipher: string | null;
	certificates: ChainResult;
};

export async function runPostQuantumProbe(host: string, ip: string): Promise<PostQuantumProbe> {
	const started = Date.now();
	const [keyExchange, certificates, tls10, tls11, tls12, staticRsa] = await Promise.all([
		probeKeyExchange(ip, host),
		probeChain(ip, host),
		probeVersion(ip, legacyClientHello(host, 1, LEGACY_CIPHERS), 'TLSv1.0'),
		probeVersion(ip, legacyClientHello(host, 2, LEGACY_CIPHERS), 'TLSv1.1'),
		probeVersion(ip, legacyClientHello(host, 3, LEGACY_CIPHERS), 'TLSv1.2'),
		probeVersion(ip, legacyClientHello(host, 3, STATIC_RSA_CIPHERS), 'TLSv1.2'),
	]);

	const negotiated = keyExchange.tlsVersion;
	let minTlsVersion: MinTlsVersion = 'inconclusive';
	if (tls10.state === 'accepted' || negotiated === 'TLSv1.0') minTlsVersion = 'TLSv1.0';
	else if (tls11.state === 'accepted' || negotiated === 'TLSv1.1') minTlsVersion = 'TLSv1.1';
	else if (tls10.state === 'inconclusive' || tls11.state === 'inconclusive')
		minTlsVersion = 'inconclusive';
	else if (tls12.state === 'accepted' || negotiated === 'TLSv1.2') minTlsVersion = 'TLSv1.2';
	else if (tls12.state === 'rejected' && negotiated === 'TLSv1.3') minTlsVersion = 'TLSv1.3';

	return {
		host,
		address: ip,
		scannedAt: new Date().toISOString(),
		durationMs: Date.now() - started,
		keyExchange,
		minTlsVersion,
		staticRsa: staticRsa.state,
		staticRsaCipher: staticRsa.hello?.cipherSuite ?? null,
		certificates,
	};
}
