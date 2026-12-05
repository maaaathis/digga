import naturalCompare from 'natural-compare-lite';

import type { RawRecord } from './types';

/**
 * SRV records live under `_service._proto.<domain>`, never at the apex, so a
 * plain lookup of the domain finds nothing. These are the owner names worth
 * probing: the services people actually publish SRV records for.
 */
export const SRV_SERVICES: { label: string; description: string }[] = [
	{ label: '_autodiscover._tcp', description: 'Exchange Autodiscover' },
	{ label: '_submission._tcp', description: 'Mail submission' },
	{ label: '_submissions._tcp', description: 'Mail submission over TLS' },
	{ label: '_imap._tcp', description: 'IMAP' },
	{ label: '_imaps._tcp', description: 'IMAP over TLS' },
	{ label: '_pop3._tcp', description: 'POP3' },
	{ label: '_pop3s._tcp', description: 'POP3 over TLS' },
	{ label: '_caldav._tcp', description: 'CalDAV' },
	{ label: '_caldavs._tcp', description: 'CalDAV over TLS' },
	{ label: '_carddav._tcp', description: 'CardDAV' },
	{ label: '_carddavs._tcp', description: 'CardDAV over TLS' },
	{ label: '_sip._tcp', description: 'SIP' },
	{ label: '_sip._udp', description: 'SIP' },
	{ label: '_sip._tls', description: 'SIP over TLS' },
	{ label: '_sipfederationtls._tcp', description: 'Microsoft Teams federation' },
	{ label: '_xmpp-client._tcp', description: 'XMPP client' },
	{ label: '_xmpp-server._tcp', description: 'XMPP server' },
	{ label: '_matrix._tcp', description: 'Matrix federation' },
	{ label: '_matrix-fed._tcp', description: 'Matrix federation' },
	{ label: '_ldap._tcp', description: 'LDAP' },
	{ label: '_kerberos._udp', description: 'Kerberos' },
	{ label: '_minecraft._tcp', description: 'Minecraft server' },
	{ label: '_ts3._udp', description: 'TeamSpeak 3' },
];

const DESCRIPTION_BY_LABEL = new Map(SRV_SERVICES.map(s => [s.label, s.description]));

/** Human name of the service an SRV owner name advertises, if it is one we know. */
export function srvServiceDescription(name: string): string | null {
	const labels = name.toLowerCase().split('.');
	if (labels.length < 2) return null;
	return DESCRIPTION_BY_LABEL.get(`${labels[0]}.${labels[1]}`) ?? null;
}

export type SrvData = { priority: number; weight: number; port: number; target: string };

/** Parses SRV RDATA in presentation form: `priority weight port target`. */
export function parseSrvData(data: string): SrvData | null {
	const match = /^(\d+)\s+(\d+)\s+(\d+)\s+(\S+)$/.exec(data.trim());
	if (!match) return null;
	return {
		priority: Number(match[1]),
		weight: Number(match[2]),
		port: Number(match[3]),
		target: match[4],
	};
}

/** Groups SRV records by service, then in the order a client would try them. */
export function sortSrvRecords(records: RawRecord[]): RawRecord[] {
	return [...records].sort((a, b) => {
		if (a.name !== b.name) return naturalCompare(a.name, b.name);
		const left = parseSrvData(a.data);
		const right = parseSrvData(b.data);
		if (!left || !right) return naturalCompare(a.data, b.data);
		return left.priority - right.priority || right.weight - left.weight;
	});
}
