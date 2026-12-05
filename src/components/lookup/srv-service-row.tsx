'use client';

import { ChevronRight } from 'lucide-react';
import dynamic from 'next/dynamic';
import { type FC, useState } from 'react';

import { trackEvent } from '@/lib/analytics';
import type { RawRecord } from '@/lib/dns/types';

const SrvDetailsModal = dynamic(() => import('@/components/lookup/srv-details-modal'), {
	ssr: false,
});

type SrvServiceRowProps = {
	domain: string;
	record: RawRecord;
	service: string;
	endpoint: string;
};

/** One advertised service; opens the full SRV record details on click. */
const SrvServiceRow: FC<SrvServiceRowProps> = ({ domain, record, service, endpoint }) => {
	const [open, setOpen] = useState(false);
	const [mounted, setMounted] = useState(false);

	return (
		<li>
			<button
				type="button"
				onClick={() => {
					trackEvent('srv-inspect', { domain, service });
					setMounted(true);
					setOpen(true);
				}}
				className="group bg-muted/40 hover:bg-muted/60 flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs transition-colors"
			>
				<span className="text-muted-foreground shrink-0">{service}</span>
				<span className="flex min-w-0 items-center gap-1.5">
					<span className="truncate font-mono">{endpoint}</span>
					<ChevronRight className="text-muted-foreground size-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" />
				</span>
			</button>
			{mounted ? (
				<SrvDetailsModal domain={domain} record={record} open={open} onOpenChange={setOpen} />
			) : null}
		</li>
	);
};

export default SrvServiceRow;
