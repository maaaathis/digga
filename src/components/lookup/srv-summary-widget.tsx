import { Network } from 'lucide-react';
import Link from 'next/link';
import type { FC } from 'react';

import SrvServiceRow from '@/components/lookup/srv-service-row';
import Widget from '@/components/lookup/widget';
import { parseSrvData, sortSrvRecords, srvServiceDescription } from '@/lib/dns/srv';
import type { RawRecord } from '@/lib/dns/types';

const MAX_ROWS = 6;

type SrvSummaryWidgetProps = {
	domain: string;
	records: RawRecord[];
};

/** Compact list of the services a domain advertises via SRV. Renders nothing without any. */
const SrvSummaryWidget: FC<SrvSummaryWidgetProps> = ({ domain, records }) => {
	// Only records that point somewhere; a "." target means the service is not offered.
	const services = sortSrvRecords(records).flatMap(record => {
		const srv = parseSrvData(record.data);
		if (!srv || srv.target === '.') return [];
		const owner = record.name.replace(/\.$/, '');
		return [
			{
				key: `${owner}-${record.data}`,
				record,
				service: srvServiceDescription(owner) ?? owner.split('.').slice(0, 2).join('.'),
				endpoint: `${srv.target.replace(/\.$/, '')}:${srv.port}`,
			},
		];
	});

	if (services.length === 0) return null;

	return (
		<Widget
			variant="section"
			title="Services"
			icon={<Network className="size-3.5" />}
			action={
				<Link
					href={`/lookup/${domain}/dns`}
					className="text-muted-foreground hover:text-foreground font-mono text-xs"
				>
					SRV
				</Link>
			}
		>
			<ul className="space-y-1.5">
				{services.slice(0, MAX_ROWS).map(item => (
					<SrvServiceRow
						key={item.key}
						domain={domain}
						record={item.record}
						service={item.service}
						endpoint={item.endpoint}
					/>
				))}
				{services.length > MAX_ROWS ? (
					<li className="text-muted-foreground pt-1 text-center text-xs">
						and {services.length - MAX_ROWS} more.{' '}
						<Link
							href={`/lookup/${domain}/dns`}
							className="hover:text-foreground underline-offset-4 hover:underline"
						>
							See all
						</Link>
					</li>
				) : null}
			</ul>
		</Widget>
	);
};

export default SrvSummaryWidget;
