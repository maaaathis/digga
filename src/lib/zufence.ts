import 'server-only';

import { type Assessment, Zufence } from '@zufence/node';

import { siteUrl } from '@/lib/seo';

export const zufence = process.env.ZUFENCE_SECRET_KEY
	? new Zufence({
			secretKey: process.env.ZUFENCE_SECRET_KEY,
			apiUrl: process.env.ZUFENCE_API_URL,
			timeoutMs: 3000,
		})
	: null;

/** Hostname the widget must have fetched its challenge from. */
const EXPECTED_HOSTNAME = new URL(siteUrl()).hostname;

/**
 * Captcha findings the project config sets to block. They fail the check
 * even in monitor mode, where the assessment itself always allows.
 */
const BLOCKING_CAPTCHA_SIGNALS = new Set([
	'captcha_missing',
	'captcha_invalid',
	'captcha_replayed',
	'captcha_automation',
	'captcha_natives_tampered',
	'captcha_engine_mismatch',
	'captcha_instrumentation_failed',
	'captcha_synthetic_input',
	'captcha_decoy',
	'captcha_honeypot',
	'captcha_agent_trap',
	'captcha_hold_missing',
	'captcha_hold_synthetic',
]);

export type CaptchaCheck = {
	ok: boolean;
	reason: string;
};

/**
 * Whether the captcha in an assessment was solved for this site and action.
 * `captcha.result` carries the same verdict verifyCaptcha returns; the
 * signal list is only a fallback for assessments without it.
 */
export function checkCaptcha(assessment: Assessment, expectedAction: string): CaptchaCheck {
	const shield = assessment.shields.find(outcome => outcome.shield === 'captcha');
	if (!shield || shield.status !== 'ok') {
		return { ok: false, reason: `shield_${shield?.status ?? 'missing'}` };
	}

	const facts = shield.facts;
	const result = facts['captcha.result'];
	if (typeof result === 'string') {
		if (result !== 'valid') return { ok: false, reason: result };
	} else {
		const ids = new Set(assessment.signals.map(signal => signal.id));
		const blocking = [...ids].find(id => BLOCKING_CAPTCHA_SIGNALS.has(id));
		if (blocking) return { ok: false, reason: blocking };
		if (!ids.has('captcha_passed')) return { ok: false, reason: 'not_passed' };
	}

	if (facts['captcha.action'] !== expectedAction) {
		return { ok: false, reason: 'action_mismatch' };
	}
	const hostname = facts['captcha.hostname'];
	if (typeof hostname === 'string' && hostname !== EXPECTED_HOSTNAME) {
		return { ok: false, reason: 'hostname_mismatch' };
	}

	if (assessment.decision === 'block') return { ok: false, reason: 'blocked' };
	return { ok: true, reason: 'passed' };
}

export function summarize(assessment: Assessment) {
	return {
		id: assessment.id,
		score: assessment.score,
		decision: assessment.decision,
		recommended: assessment.recommendedDecision,
		signals: assessment.signals.map(signal => signal.id),
	};
}
