import {
	ArrowRight,
	Atom,
	CalendarClock,
	FileKey2,
	KeyRound,
	ListChecks,
	ShieldAlert,
	Timer,
} from 'lucide-react';
import Link from 'next/link';
import type { FC } from 'react';

import StateNotice from '@/components/lookup/state-notice';
import Widget from '@/components/lookup/widget';
import { Badge } from '@/components/ui/badge';
import type { PostQuantumErrorReason, PostQuantumResult } from '@/lib/post-quantum';
import type {
	Check,
	CheckStatus,
	Grade,
	Pillar,
	PostQuantumReport as Report,
	Recommendation,
} from '@/lib/post-quantum/scoring';
import { cn } from '@/lib/utils';

type Tone = 'positive' | 'neutral' | 'warning' | 'error';

export function gradeTone(grade: Grade): Tone {
	if (grade.startsWith('A')) return 'positive';
	if (grade.startsWith('B')) return 'neutral';
	if (grade === 'F') return 'error';
	return 'warning';
}

export const TONE_BADGE: Record<Tone, string> = {
	positive: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
	neutral: 'bg-sky-500/15 text-sky-700 dark:text-sky-400',
	warning: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
	error: 'bg-red-500/15 text-red-700 dark:text-red-400',
};

const STATUS_DOT: Record<CheckStatus, string> = {
	pass: 'bg-emerald-500',
	info: 'bg-muted-foreground/50',
	warn: 'bg-amber-500',
	fail: 'bg-red-500',
};

const PRIORITY: Record<Recommendation['priority'], { label: string; className: string }> = {
	now: { label: 'Fix now', className: TONE_BADGE.error },
	next: { label: 'Next', className: TONE_BADGE.warning },
	good: { label: 'Good', className: TONE_BADGE.positive },
};

export const ERROR_COPY: Record<PostQuantumErrorReason, { title: string; description: string }> = {
	'timeout': {
		title: 'No response on port 443',
		description: 'The host did not answer our handshake in time. It may be down or blocking us.',
	},
	'refused': {
		title: 'Connection refused',
		description: 'Nothing accepted an HTTPS connection on port 443 for this host.',
	},
	'dns': {
		title: 'Host did not resolve',
		description: 'We could not resolve this domain to an address, so there was nothing to test.',
	},
	'blocked': {
		title: 'Host points to a private address',
		description:
			'This domain only resolves to private, local or reserved addresses, so we do not connect to it.',
	},
	'handshake': {
		title: 'Handshake rejected',
		description:
			'The server rejected every ClientHello we offered, including classical and legacy ones.',
	},
	'rate-limited': {
		title: 'Slow down a little',
		description:
			'Each check opens several connections to the target, so fresh checks are limited. Try again in a few seconds.',
	},
	'unknown': {
		title: 'Could not run the check',
		description: 'The handshake failed for an unexpected reason.',
	},
};

const CheckRow: FC<{ check: Check }> = ({ check }) => (
	<li className="bg-muted/40 flex items-center justify-between gap-4 rounded-lg px-3 py-2.5">
		<span className="text-muted-foreground flex items-center gap-2.5 text-sm">
			<span
				aria-hidden
				className={cn('size-1.5 shrink-0 rounded-full', STATUS_DOT[check.status])}
			/>
			{check.label}
		</span>
		<span
			className={cn(
				'text-foreground truncate text-right text-sm',
				check.mono && 'font-mono text-xs',
			)}
		>
			{check.value}
		</span>
	</li>
);

const PillarSection: FC<{ title: string; icon: typeof KeyRound; pillar: Pillar }> = ({
	title,
	icon: Icon,
	pillar,
}) => (
	<Widget
		variant="section"
		title={title}
		icon={<Icon className="size-3.5" />}
		action={
			<span className="text-muted-foreground font-mono text-xs tabular-nums">
				<span className="text-foreground">{pillar.score}</span> / {pillar.max}
			</span>
		}
	>
		<div className="bg-muted mb-4 h-1 w-full overflow-hidden rounded-full">
			<div
				className="bg-foreground h-full rounded-full"
				style={{ width: `${(pillar.score / pillar.max) * 100}%` }}
			/>
		</div>
		<p className="text-foreground text-sm font-medium">{pillar.label}</p>
		<p className="text-muted-foreground mt-1 mb-4 text-sm leading-relaxed">{pillar.summary}</p>
		<ul className="space-y-1.5">
			{pillar.checks.map(check => (
				<CheckRow key={check.label} check={check} />
			))}
		</ul>
	</Widget>
);

function formatDate(input: string): string {
	return new Date(input).toLocaleDateString('en-US', {
		year: 'numeric',
		month: 'short',
		day: '2-digit',
	});
}

const ReportBody: FC<{ report: Report }> = ({ report }) => {
	const tone = gradeTone(report.grade);
	return (
		<div className="space-y-10">
			<div className="border-border/60 bg-card/40 flex flex-col gap-5 rounded-2xl border p-5 sm:flex-row sm:items-center">
				<div
					className={cn(
						'inline-flex size-20 shrink-0 items-center justify-center rounded-2xl font-display text-4xl font-semibold',
						TONE_BADGE[tone],
					)}
				>
					{report.grade}
				</div>
				<div className="min-w-0 flex-1">
					<p className="text-foreground text-lg font-semibold tracking-tight">{report.verdict}</p>
					<p className="text-muted-foreground mt-1 text-sm leading-relaxed">{report.summary}</p>
				</div>
				<div className="shrink-0 sm:text-right">
					<p className="font-mono text-2xl font-semibold tabular-nums">
						{report.score}
						<span className="text-muted-foreground text-sm font-normal"> / 100</span>
					</p>
					{report.keyExchange ? (
						<Badge
							className={cn(
								'mt-1 font-mono',
								report.keyExchange.postQuantum ? TONE_BADGE.positive : TONE_BADGE.warning,
							)}
						>
							{report.keyExchange.name}
						</Badge>
					) : null}
				</div>
			</div>

			{report.p256Ca ? (
				<div className="flex items-start gap-3 rounded-2xl border border-red-500/30 bg-red-500/5 p-5">
					<ShieldAlert className="mt-0.5 size-5 shrink-0 text-red-600 dark:text-red-400" />
					<div className="text-sm">
						<p className="text-foreground font-medium">
							{report.p256Ca.cutoffPassed
								? 'Chrome and Apple no longer trust this chain'
								: `Chrome and Apple distrust this chain in ${report.p256Ca.daysUntilCutoff} days`}
						</p>
						<p className="text-muted-foreground mt-1 leading-relaxed">
							The {report.p256Ca.role} CA {report.p256Ca.subject} uses an ECDSA P-256 key. Both
							browsers stop trusting P-256 CA keys on March 15, 2027.
						</p>
					</div>
				</div>
			) : null}

			<div className="grid grid-cols-1 gap-x-12 gap-y-10 lg:grid-cols-2">
				<PillarSection title="Traffic encryption" icon={KeyRound} pillar={report.traffic} />
				<PillarSection title="Certificates" icon={FileKey2} pillar={report.certificates} />
			</div>

			{report.recommendations.length > 0 ? (
				<Widget variant="section" title="What to do" icon={<ListChecks className="size-3.5" />}>
					<ol className="space-y-2">
						{report.recommendations.map(item => (
							<li key={item.title} className="bg-muted/40 flex items-start gap-3 rounded-lg p-3">
								<Badge className={cn('mt-0.5 shrink-0', PRIORITY[item.priority].className)}>
									{PRIORITY[item.priority].label}
								</Badge>
								<div className="min-w-0">
									<p className="text-foreground text-sm font-medium">{item.title}</p>
									<p className="text-muted-foreground mt-0.5 text-sm leading-relaxed">
										{item.detail}
									</p>
								</div>
							</li>
						))}
					</ol>
				</Widget>
			) : null}

			{report.chain.length > 0 ? (
				<Widget variant="section" title="Chain" icon={<CalendarClock className="size-3.5" />}>
					<ol className="space-y-2">
						{report.chain.map((cert, index) => (
							<li
								key={`${cert.fingerprint256}-${index}`}
								className="bg-muted/40 flex flex-col gap-2 rounded-lg px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
							>
								<div className="flex min-w-0 items-center gap-3">
									<span className="text-muted-foreground font-mono text-[10px] tabular-nums">
										{String(index + 1).padStart(2, '0')}
									</span>
									<div className="min-w-0">
										<p className="text-foreground truncate text-sm">{cert.subject}</p>
										<p className="text-muted-foreground text-xs">
											{cert.role} · valid until {formatDate(cert.validTo)}
										</p>
									</div>
								</div>
								<div className="flex shrink-0 flex-wrap gap-1.5 pl-7 sm:pl-0">
									<Badge variant="secondary" className="font-mono">
										{cert.crypto.keyLabel}
									</Badge>
									<Badge variant="secondary" className="font-mono">
										{cert.crypto.signatureAlgorithm}
									</Badge>
								</div>
							</li>
						))}
					</ol>
				</Widget>
			) : null}

			<p className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
				<span className="inline-flex items-center gap-1.5">
					<Timer className="size-3.5" />
					Scanned {report.host} ({report.address}) in {report.durationMs} ms
				</span>
				<a
					href="https://github.com/rauchg/ismywebsitepostquantum#scoring-algorithm-100-points"
					target="_blank"
					rel="noreferrer"
					className="hover:text-foreground underline-offset-2 hover:underline"
				>
					Scoring methodology
				</a>
			</p>
		</div>
	);
};

type PostQuantumReportProps = { domain: string; result: PostQuantumResult };

const PostQuantumReport: FC<PostQuantumReportProps> = ({ domain, result }) => {
	if (result.kind === 'error') {
		const copy = ERROR_COPY[result.reason];
		return (
			<StateNotice
				tone="warning"
				icon={<Atom className="size-9" />}
				title={copy.title}
				description={copy.description}
				footnote={`${domain} · port 443`}
			/>
		);
	}
	return <ReportBody report={result.report} />;
};

export const PostQuantumSummaryCard: FC<PostQuantumReportProps> = ({ domain, result }) => {
	const href = `/lookup/${domain}/post-quantum`;
	if (result.kind === 'error') {
		return (
			<div className="border-border/60 bg-card/40 flex items-center gap-3 rounded-2xl border p-5">
				<span className="bg-muted text-muted-foreground inline-flex size-9 items-center justify-center rounded-xl">
					<Atom className="size-5" />
				</span>
				<div className="min-w-0">
					<p className="text-foreground text-sm font-medium">Post-quantum check unavailable</p>
					<p className="text-muted-foreground text-xs">{ERROR_COPY[result.reason].title}</p>
				</div>
			</div>
		);
	}

	const { report } = result;
	const tone = gradeTone(report.grade);
	return (
		<Link
			href={href}
			className="group border-border/60 bg-card/40 hover:bg-card flex items-center gap-4 rounded-2xl border p-5 transition-colors"
		>
			<span
				className={cn(
					'inline-flex size-11 shrink-0 items-center justify-center rounded-xl font-display text-xl font-semibold',
					TONE_BADGE[tone],
				)}
			>
				{report.grade}
			</span>
			<div className="min-w-0 flex-1">
				<p className="text-foreground text-sm font-medium">{report.verdict}</p>
				<p className="text-muted-foreground truncate text-xs">
					Post-quantum readiness {report.score} / 100
					{report.keyExchange ? ` · ${report.keyExchange.name}` : ''}
				</p>
			</div>
			<span className="text-muted-foreground group-hover:text-foreground inline-flex shrink-0 items-center gap-1 text-xs transition-colors">
				Full report
				<ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
			</span>
		</Link>
	);
};

export default PostQuantumReport;
