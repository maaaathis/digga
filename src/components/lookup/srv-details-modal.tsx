'use client';

import { ArrowUpDown, Clock, Hash, Layers, Plug, Scale, Server } from 'lucide-react';
import Link from 'next/link';
import { type FC, type ReactNode, useEffect, useState } from 'react';

import CopyButton from '@/components/copy-button';
import IpLink from '@/components/lookup/ip-link';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import {
	Drawer,
	DrawerContent,
	DrawerDescription,
	DrawerHeader,
	DrawerTitle,
} from '@/components/ui/drawer';
import { Skeleton } from '@/components/ui/skeleton';
import { useMediaQuery } from '@/hooks/use-media-query';
import { resolveRecordType } from '@/lib/dns/doh';
import { parseSrvData, srvServiceDescription } from '@/lib/dns/srv';
import type { RawRecord } from '@/lib/dns/types';

type SrvDetailsModalProps = {
	domain: string;
	record: RawRecord;
	open: boolean;
	onOpenChange: (open: boolean) => void;
};

const SrvDetailsModal: FC<SrvDetailsModalProps> = ({ domain, record, open, onOpenChange }) => {
	const isDesktop = useMediaQuery('(min-width: 640px)');
	const owner = record.name.replace(/\.$/, '');
	const service = srvServiceDescription(owner) ?? owner.split('.').slice(0, 2).join('.');

	const title = <span className="text-base">{service}</span>;
	const description = 'SRV record details';
	const body = <Body domain={domain} record={record} open={open} />;

	if (isDesktop) {
		return (
			<Dialog open={open} onOpenChange={onOpenChange}>
				<DialogContent className="grid-cols-1 sm:max-w-md">
					<DialogHeader>
						<DialogTitle asChild>
							<div>{title}</div>
						</DialogTitle>
						<DialogDescription>{description}</DialogDescription>
					</DialogHeader>
					{body}
				</DialogContent>
			</Dialog>
		);
	}

	return (
		<Drawer open={open} onOpenChange={onOpenChange}>
			<DrawerContent>
				<DrawerHeader className="text-left">
					<DrawerTitle asChild>
						<div>{title}</div>
					</DrawerTitle>
					<DrawerDescription>{description}</DrawerDescription>
				</DrawerHeader>
				<div className="px-4 pb-6">{body}</div>
			</DrawerContent>
		</Drawer>
	);
};

const Section: FC<{ title: string; children: ReactNode }> = ({ title, children }) => (
	<div>
		<p className="text-muted-foreground mb-1.5 text-[10px] font-semibold tracking-wider uppercase">
			{title}
		</p>
		<dl className="border-border/60 divide-border/50 divide-y rounded-xl border">{children}</dl>
	</div>
);

const Row: FC<{ icon: ReactNode; label: string; children: ReactNode }> = ({
	icon,
	label,
	children,
}) => (
	<div className="flex items-start justify-between gap-4 px-3 py-2.5">
		<dt className="text-muted-foreground flex shrink-0 items-center gap-2 text-xs">
			{icon}
			{label}
		</dt>
		<dd className="text-foreground min-w-0 text-right text-sm break-words">{children}</dd>
	</div>
);

function formatTtl(ttl: number): string {
	if (ttl < 60) return `${ttl} seconds`;
	if (ttl < 3600) return `${Math.round(ttl / 60)} minutes`;
	if (ttl < 86_400) return `${Math.round(ttl / 3600)} hours`;
	return `${Math.round(ttl / 86_400)} days`;
}

const Body: FC<{ domain: string; record: RawRecord; open: boolean }> = ({
	domain,
	record,
	open,
}) => {
	const srv = parseSrvData(record.data);
	const owner = record.name.replace(/\.$/, '');
	const [serviceLabel, protoLabel] = owner.split('.');
	const target = srv?.target.replace(/\.$/, '') ?? '';
	const endpoint = srv ? `${target}:${srv.port}` : record.data;
	const raw = `${owner}. ${record.TTL} IN SRV ${record.data}`;

	return (
		<div className="space-y-5">
			<div className="border-border/60 bg-muted/30 flex items-center gap-3 rounded-xl border p-4">
				<span className="bg-background border-border/60 text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-lg border">
					<Plug className="size-4" />
				</span>
				<div className="min-w-0 flex-1">
					<p className="text-muted-foreground text-[11px]">Endpoint</p>
					<p className="flex items-center gap-1 font-mono text-sm">
						<span className="break-all">{endpoint}</span>
						<CopyButton value={endpoint} />
					</p>
				</div>
			</div>

			<Section title="Record">
				<Row icon={<Layers className="size-3.5" />} label="Name">
					<span className="flex items-center justify-end gap-1 font-mono">
						<span className="break-all">{owner}</span>
						<CopyButton value={owner} />
					</span>
				</Row>
				{serviceLabel?.startsWith('_') && protoLabel?.startsWith('_') ? (
					<Row icon={<Hash className="size-3.5" />} label="Service">
						<span className="font-mono">
							{serviceLabel.slice(1)} over {protoLabel.slice(1).toUpperCase()}
						</span>
					</Row>
				) : null}
				{srv ? (
					<>
						<Row icon={<ArrowUpDown className="size-3.5" />} label="Priority">
							<span className="font-mono">{srv.priority}</span>
							<span className="text-muted-foreground ml-1.5 text-xs">lower is tried first</span>
						</Row>
						<Row icon={<Scale className="size-3.5" />} label="Weight">
							<span className="font-mono">{srv.weight}</span>
							<span className="text-muted-foreground ml-1.5 text-xs">share within a priority</span>
						</Row>
					</>
				) : null}
				<Row icon={<Clock className="size-3.5" />} label="TTL">
					{formatTtl(record.TTL)}
				</Row>
			</Section>

			{srv && target !== '' && target !== '.' ? (
				<Section title="Target host">
					<TargetAddresses target={target} open={open} />
				</Section>
			) : null}

			<div className="space-y-1.5">
				<p className="text-muted-foreground text-[10px] font-semibold tracking-wider uppercase">
					Raw
				</p>
				<div className="border-border/60 bg-muted/30 flex items-start gap-2 rounded-xl border px-3 py-2.5">
					<code className="min-w-0 flex-1 font-mono text-xs break-all">{raw}</code>
					<CopyButton value={raw} />
				</div>
			</div>

			<Link
				href={`/lookup/${domain}/dns`}
				className="text-muted-foreground hover:text-foreground block text-center text-xs underline-offset-4 hover:underline"
			>
				All DNS records
			</Link>
		</div>
	);
};

type Addresses = { target: string; ips: string[] };

/** Where the endpoint actually lives: the A and AAAA records of the SRV target. */
const TargetAddresses: FC<{ target: string; open: boolean }> = ({ target, open }) => {
	const [loaded, setLoaded] = useState<Addresses | null>(null);

	useEffect(() => {
		if (!open) return;
		const controller = new AbortController();
		const options = { signal: controller.signal };
		void Promise.all([
			resolveRecordType('cloudflare', target, 'A', options),
			resolveRecordType('cloudflare', target, 'AAAA', options),
		])
			.then(([a, aaaa]) => {
				// A CNAME chain also lands in the answer; keep only the addresses.
				const ips = [...new Set([...a, ...aaaa].map(record => record.data))];
				setLoaded({ target, ips });
			})
			.catch(() => {});
		return () => controller.abort();
	}, [open, target]);

	const addresses = loaded?.target === target ? loaded : null;

	return (
		<>
			<Row icon={<Server className="size-3.5" />} label="Host">
				<span className="flex items-center justify-end gap-1 font-mono">
					<span className="break-all">{target}</span>
					<CopyButton value={target} />
				</span>
			</Row>
			{addresses === null ? (
				<div className="px-3 py-2.5">
					<Skeleton className="h-5 w-full rounded-md" />
				</div>
			) : addresses.ips.length === 0 ? (
				<Row icon={<Server className="size-3.5" />} label="Addresses">
					<span className="text-muted-foreground italic">does not resolve</span>
				</Row>
			) : (
				addresses.ips.map(ip => (
					<Row key={ip} icon={<Server className="size-3.5" />} label="Address">
						<IpLink ip={ip} className="font-mono" />
					</Row>
				))
			)}
		</>
	);
};

export default SrvDetailsModal;
