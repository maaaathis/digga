import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { type FC, Suspense } from 'react';

import { PostQuantumSummaryCard } from '@/components/lookup/post-quantum-report';
import TlsReport from '@/components/lookup/tls-report';
import { Skeleton } from '@/components/ui/skeleton';
import { isValidLookupDomain, normalizeDomain } from '@/lib/domain';
import { shouldIndexLookup } from '@/lib/lookup-indexing';
import { getPostQuantumReport } from '@/lib/post-quantum';
import { buildMetadata } from '@/lib/seo';
import { getTlsCertificate } from '@/lib/tls';

export const fetchCache = 'default-no-store';

export async function generateMetadata({
	params,
}: PageProps<'/lookup/[domain]/tls'>): Promise<Metadata> {
	const { domain } = await params;
	const normalized = normalizeDomain(decodeURIComponent(domain));
	return buildMetadata({
		title: `TLS certificate for ${normalized}`,
		description: `Live TLS/SSL certificate check for ${normalized}. See the issuer, validity window, expiry countdown, protocol, cipher, SANs, chain, and post-quantum readiness.`,
		path: `/lookup/${normalized}/tls`,
		noIndex: !(await shouldIndexLookup(normalized)),
		image: `/lookup/${normalized}/opengraph-image`,
	});
}

const PostQuantumSummary: FC<{ domain: string }> = async ({ domain }) => (
	<PostQuantumSummaryCard domain={domain} result={await getPostQuantumReport(domain)} />
);

const TlsPage: FC<PageProps<'/lookup/[domain]/tls'>> = async ({ params }) => {
	const { domain: raw } = await params;
	const domain = normalizeDomain(decodeURIComponent(raw));
	if (!isValidLookupDomain(domain)) notFound();

	const result = await getTlsCertificate(domain);

	return (
		<TlsReport
			domain={domain}
			result={result}
			postQuantum={
				<Suspense fallback={<Skeleton className="h-[86px] w-full rounded-2xl" />}>
					<PostQuantumSummary domain={domain} />
				</Suspense>
			}
		/>
	);
};

export default TlsPage;
