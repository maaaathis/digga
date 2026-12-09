import type { FC } from 'react';

import ToolLanding from '@/components/tool/tool-landing';
import { toolMetadata } from '@/lib/seo';

export const metadata = toolMetadata('post-quantum');

const Page: FC = () => <ToolLanding slug="post-quantum" />;

export default Page;
