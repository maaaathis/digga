'use client';

import { defineZufenceCaptcha } from '@zufence/browser';
import { type FC, useEffect, useRef } from 'react';

declare module 'react' {
	namespace JSX {
		interface IntrinsicElements {
			'zufence-captcha': React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & {
				'site-key': string;
				'api-url'?: string;
				'auto'?: boolean;
				'label'?: string;
			};
		}
	}
}

defineZufenceCaptcha();

type ZufenceCaptchaProps = {
	siteKey: string;
	onVerify: (token: string) => void;
	onExpire?: () => void;
	resetSignal?: number;
};

const ZufenceCaptcha: FC<ZufenceCaptchaProps> = ({
	siteKey,
	onVerify,
	onExpire,
	resetSignal = 0,
}) => {
	const elementRef = useRef<HTMLElement>(null);
	const callbacksRef = useRef({ onVerify, onExpire });

	useEffect(() => {
		callbacksRef.current = { onVerify, onExpire };
	});

	useEffect(() => {
		const element = elementRef.current;
		if (!element) return;

		const handleVerified = (event: Event) => {
			const token = (event as CustomEvent<{ token: string }>).detail?.token;
			if (token) callbacksRef.current.onVerify(token);
		};
		const handleLost = () => callbacksRef.current.onExpire?.();

		element.addEventListener('zufence:verified', handleVerified);
		element.addEventListener('zufence:expired', handleLost);
		element.addEventListener('zufence:error', handleLost);
		return () => {
			element.removeEventListener('zufence:verified', handleVerified);
			element.removeEventListener('zufence:expired', handleLost);
			element.removeEventListener('zufence:error', handleLost);
		};
	}, [resetSignal]);

	return (
		<zufence-captcha
			key={resetSignal}
			ref={elementRef}
			site-key={siteKey}
			suppressHydrationWarning
		/>
	);
};

export default ZufenceCaptcha;
