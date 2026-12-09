import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { FC } from 'react';

import PostQuantumReport from '@/components/lookup/post-quantum-report';
import { isValidLookupDomain, normalizeDomain } from '@/lib/domain';
import { shouldIndexLookup } from '@/lib/lookup-indexing';
import { getPostQuantumReport } from '@/lib/post-quantum';
import { buildMetadata } from '@/lib/seo';

export const fetchCache = 'default-no-store';

export async function generateMetadata({
	params,
}: PageProps<'/lookup/[domain]/post-quantum'>): Promise<Metadata> {
	const { domain } = await params;
	const normalized = normalizeDomain(decodeURIComponent(domain));
	const [indexable, result] = await Promise.all([
		shouldIndexLookup(normalized),
		isValidLookupDomain(normalized) ? getPostQuantumReport(normalized) : null,
	]);
	return buildMetadata({
		title: `Is ${normalized} post-quantum?`,
		description:
			result?.kind === 'ok'
				? `${normalized} scores ${result.report.grade} (${result.report.score}/100) for post-quantum readiness. ${result.report.verdict}${result.report.keyExchange ? ` with ${result.report.keyExchange.name}` : ''}. Live TLS handshake and certificate chain check.`
				: `Live post-quantum TLS check for ${normalized}. See whether it negotiates X25519MLKEM768, how strong its certificate chain is, and its readiness grade.`,
		path: `/lookup/${normalized}/post-quantum`,
		// Failed or rate limited scans render a notice, not a report worth indexing.
		noIndex: !indexable || result?.kind !== 'ok',
		image: `/lookup/${normalized}/opengraph-image`,
	});
}

const PostQuantumPage: FC<PageProps<'/lookup/[domain]/post-quantum'>> = async ({ params }) => {
	const { domain: raw } = await params;
	const domain = normalizeDomain(decodeURIComponent(raw));
	if (!isValidLookupDomain(domain)) notFound();

	const result = await getPostQuantumReport(domain);

	return <PostQuantumReport domain={domain} result={result} />;
};

export default PostQuantumPage;
