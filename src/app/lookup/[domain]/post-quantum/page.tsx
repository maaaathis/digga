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
	return buildMetadata({
		title: `Is ${normalized} post-quantum?`,
		description: `Live post-quantum TLS check for ${normalized}. See whether it negotiates X25519MLKEM768, how strong its certificate chain is, and its readiness grade.`,
		path: `/lookup/${normalized}/post-quantum`,
		noIndex: !(await shouldIndexLookup(normalized)),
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
