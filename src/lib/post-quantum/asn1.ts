// Adapted from github.com/rauchg/ismywebsitepostquantum
// Copyright (c) 2026 Guillermo Rauch, MIT License

type DerNode = {
	tag: number;
	contentStart: number;
	end: number;
};

function readNode(buf: Buffer, offset: number): DerNode {
	if (offset + 1 >= buf.length) throw new Error('Truncated DER');
	const tag = buf[offset];
	let pos = offset + 1;
	let length = buf[pos++];
	if (length & 0x80) {
		const bytes = length & 0x7f;
		if (bytes === 0 || bytes > 4 || pos + bytes > buf.length) {
			throw new Error('Unsupported DER length');
		}
		length = 0;
		for (let i = 0; i < bytes; i++) length = (length << 8) | buf[pos++];
	}
	const end = pos + length;
	if (end > buf.length) throw new Error('DER node out of bounds');
	return { tag, contentStart: pos, end };
}

function children(buf: Buffer, node: DerNode): DerNode[] {
	const out: DerNode[] = [];
	let pos = node.contentStart;
	while (pos < node.end) {
		const child = readNode(buf, pos);
		out.push(child);
		pos = child.end;
	}
	return out;
}

function decodeOid(buf: Buffer, node: DerNode | undefined): string {
	if (!node || node.tag !== 0x06 || node.end <= node.contentStart) return '';
	const first = buf[node.contentStart];
	const parts = [Math.floor(first / 40), first % 40];
	let value = 0;
	for (let i = node.contentStart + 1; i < node.end; i++) {
		value = (value << 7) | (buf[i] & 0x7f);
		if ((buf[i] & 0x80) === 0) {
			parts.push(value);
			value = 0;
		}
	}
	return parts.join('.');
}

const PQ_OID_NAMES: Record<string, string> = {
	'2.16.840.1.101.3.4.3.17': 'ML-DSA-44',
	'2.16.840.1.101.3.4.3.18': 'ML-DSA-65',
	'2.16.840.1.101.3.4.3.19': 'ML-DSA-87',
	'2.16.840.1.101.3.4.3.32': 'HashML-DSA-44',
	'2.16.840.1.101.3.4.3.33': 'HashML-DSA-65',
	'2.16.840.1.101.3.4.3.34': 'HashML-DSA-87',
	'2.16.840.1.101.3.4.3.20': 'SLH-DSA-SHA2-128s',
	'2.16.840.1.101.3.4.3.21': 'SLH-DSA-SHA2-128f',
	'2.16.840.1.101.3.4.3.22': 'SLH-DSA-SHA2-192s',
	'2.16.840.1.101.3.4.3.23': 'SLH-DSA-SHA2-192f',
	'2.16.840.1.101.3.4.3.24': 'SLH-DSA-SHA2-256s',
	'2.16.840.1.101.3.4.3.25': 'SLH-DSA-SHA2-256f',
	'2.16.840.1.101.3.4.3.26': 'SLH-DSA-SHAKE-128s',
	'2.16.840.1.101.3.4.3.27': 'SLH-DSA-SHAKE-128f',
	'2.16.840.1.101.3.4.3.28': 'SLH-DSA-SHAKE-192s',
	'2.16.840.1.101.3.4.3.29': 'SLH-DSA-SHAKE-192f',
	'2.16.840.1.101.3.4.3.30': 'SLH-DSA-SHAKE-256s',
	'2.16.840.1.101.3.4.3.31': 'SLH-DSA-SHAKE-256f',
};

const SIG_OID_NAMES: Record<string, string> = {
	'1.2.840.113549.1.1.4': 'MD5 with RSA',
	'1.2.840.113549.1.1.5': 'SHA-1 with RSA',
	'1.2.840.113549.1.1.11': 'SHA-256 with RSA',
	'1.2.840.113549.1.1.12': 'SHA-384 with RSA',
	'1.2.840.113549.1.1.13': 'SHA-512 with RSA',
	'1.2.840.113549.1.1.10': 'RSA-PSS',
	'1.2.840.10045.4.1': 'ECDSA with SHA-1',
	'1.2.840.10045.4.3.2': 'ECDSA with SHA-256',
	'1.2.840.10045.4.3.3': 'ECDSA with SHA-384',
	'1.2.840.10045.4.3.4': 'ECDSA with SHA-512',
	'1.2.840.10040.4.3': 'DSA with SHA-1',
	'1.3.101.112': 'Ed25519',
	'1.3.101.113': 'Ed448',
	...PQ_OID_NAMES,
};

const WEAK_SIG_OIDS = new Set([
	'1.2.840.113549.1.1.4',
	'1.2.840.113549.1.1.5',
	'1.2.840.10045.4.1',
	'1.2.840.10040.4.3',
]);

const CURVES: Record<string, { name: string; bits: number }> = {
	'1.2.840.10045.3.1.7': { name: 'P-256', bits: 256 },
	'1.3.132.0.34': { name: 'P-384', bits: 384 },
	'1.3.132.0.35': { name: 'P-521', bits: 521 },
	'1.3.132.0.10': { name: 'secp256k1', bits: 256 },
};

export type CertKeyType = 'RSA' | 'ECDSA' | 'Ed25519' | 'Ed448' | 'ML-DSA' | 'SLH-DSA' | 'Unknown';

export type CertCrypto = {
	signatureAlgorithm: string;
	signaturePostQuantum: boolean;
	signatureWeak: boolean;
	keyType: CertKeyType;
	keyLabel: string;
	keyBits: number | null;
	curve: string | null;
	keyPostQuantum: boolean;
};

const STANDARD_RSA_SIZES = [1024, 2048, 3072, 4096, 8192];

function rsaModulusBits(buf: Buffer, bitString: DerNode): number | null {
	const rsaSeq = readNode(buf, bitString.contentStart + 1);
	const modulus = children(buf, rsaSeq)[0];
	if (!modulus || modulus.tag !== 0x02) return null;
	let start = modulus.contentStart;
	while (start < modulus.end && buf[start] === 0) start++;
	const len = modulus.end - start;
	if (len <= 0) return null;
	const bits = len * 8 - (Math.clz32(buf[start]) - 24);
	return STANDARD_RSA_SIZES.find(size => Math.abs(bits - size) <= 2) ?? bits;
}

export function parseCertCrypto(der: Buffer): CertCrypto {
	const [tbs, sigAlg] = children(der, readNode(der, 0));
	const sigOid = decodeOid(der, children(der, sigAlg)[0]);

	const result: CertCrypto = {
		signatureAlgorithm: SIG_OID_NAMES[sigOid] ?? (sigOid || 'Unknown'),
		signaturePostQuantum: sigOid in PQ_OID_NAMES,
		signatureWeak: WEAK_SIG_OIDS.has(sigOid),
		keyType: 'Unknown',
		keyLabel: 'Unknown',
		keyBits: null,
		curve: null,
		keyPostQuantum: false,
	};

	const tbsChildren = children(der, tbs);
	const spki = tbsChildren[tbsChildren[0]?.tag === 0xa0 ? 6 : 5];
	if (!spki) return result;

	const [algSeq, bitString] = children(der, spki);
	const algChildren = algSeq ? children(der, algSeq) : [];
	const keyOid = decodeOid(der, algChildren[0]);

	if (keyOid === '1.2.840.113549.1.1.1' || keyOid === '1.2.840.113549.1.1.10') {
		result.keyType = 'RSA';
		try {
			if (bitString?.tag === 0x03) result.keyBits = rsaModulusBits(der, bitString);
		} catch {
			result.keyBits = null;
		}
		result.keyLabel = result.keyBits ? `RSA-${result.keyBits}` : 'RSA';
	} else if (keyOid === '1.2.840.10045.2.1') {
		result.keyType = 'ECDSA';
		const curveOid = decodeOid(der, algChildren[1]);
		const curve = CURVES[curveOid];
		result.curve = curve?.name ?? (curveOid || null);
		result.keyBits = curve?.bits ?? null;
		result.keyLabel = curve ? `ECDSA ${curve.name}` : 'ECDSA';
	} else if (keyOid === '1.3.101.112' || keyOid === '1.3.101.113') {
		const name = keyOid === '1.3.101.112' ? 'Ed25519' : 'Ed448';
		result.keyType = name;
		result.curve = name;
		result.keyBits = name === 'Ed25519' ? 256 : 448;
		result.keyLabel = name;
	} else if (keyOid in PQ_OID_NAMES) {
		const name = PQ_OID_NAMES[keyOid];
		result.keyType = name.includes('ML-DSA') ? 'ML-DSA' : 'SLH-DSA';
		result.keyLabel = name;
		result.keyPostQuantum = true;
	} else if (keyOid) {
		result.keyLabel = keyOid;
	}

	return result;
}
