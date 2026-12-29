<script lang="ts">
	import { onMount } from 'svelte';
	import Button from '$lib/components/primitives/Button.svelte';
	import Icon from '$lib/components/primitives/Icon.svelte';
	import { getI18nContext } from '$lib/i18n/context';
	import { analytics } from '$lib/client/analytics';
	import type { ChallengeType } from '$lib/shared/constants/challenge';
	import {
		formatPercent,
		formatSeconds,
		labelChallengeType,
		labelRank
	} from '$lib/shared/presentation/format';
	import { createDuelLink } from '$lib/client/create-duel';
	import { fetchDailyShare } from '$lib/client/create-share';
	import DailySharePreview from './DailySharePreview.svelte';
	import type { DailyShareDto } from '$lib/shared/types/share';

	type Props = {
		isOpen: boolean;
		onClose: () => void;
		sessionId: string;
		publicId: string;
		shareUrl: string;
		analyticsShareId?: string;
		totalScore: number;
		accuracy: number;
		totalTimeSeconds: number;
		logicRank: string;
		challengeType: ChallengeType;
		challengeDate?: string;
	};

	let {
		isOpen,
		onClose,
		sessionId,
		publicId,
		shareUrl,
		analyticsShareId,
		totalScore,
		accuracy,
		totalTimeSeconds,
		logicRank,
		challengeType,
		challengeDate
	}: Props = $props();

	const { locale, t } = getI18nContext();

	let linkCopied = $state(false);
	let textCopied = $state(false);
	let canNativeShare = $state(false);
	let creatingDuel = $state(false);

	let duelFailed = $state(false);

	async function createDuelAndNavigate() {
		creatingDuel = true;
		duelFailed = false;
		const duelId = await createDuelLink(sessionId);
		if (duelId) window.location.href = `/duel/${duelId}`;
		else duelFailed = true;
		creatingDuel = false;
	}

	$effect(() => {
		if (!isOpen) duelFailed = false;
	});

	onMount(() => {
		canNativeShare = typeof navigator !== 'undefined' && 'share' in navigator;
	});

	let isDaily = $derived(challengeType === 'daily');

	// An official daily shares its server-built grid. `plain` is every other round, including a
	// daily attempt that is not the official one.
	let daily = $state<DailyShareDto | null>(null);
	let dailyStatus = $state<'plain' | 'loading' | 'ready' | 'failed'>('loading');
	let copyFailed = $state(false);
	let dailySection = $state<HTMLElement>();

	async function loadDaily() {
		dailyStatus = 'loading';
		const loaded = await fetchDailyShare(sessionId);
		daily = loaded?.daily ?? null;
		dailyStatus = !loaded ? 'failed' : loaded.daily ? 'ready' : 'plain';
	}

	function retryDaily() {
		// The retry button goes away, so keep keyboard focus on what replaces it.
		dailySection?.focus();
		void loadDaily();
	}

	// Reloaded on every opening, because the percentile is the current one.
	$effect(() => {
		if (!isOpen) return;
		copyFailed = false;
		if (isDaily) void loadDaily();
		else dailyStatus = 'plain';
	});

	/** Focuses the dialog when it opens and gives focus back when it closes. */
	function manageFocus(node: HTMLElement) {
		const opener = document.activeElement as HTMLElement | null;
		node.querySelector<HTMLElement>('button')?.focus();

		function keepInside(event: KeyboardEvent) {
			if (event.key !== 'Tab') return;
			const items = [
				...node.querySelectorAll<HTMLElement>(
					'a[href], button:not(:disabled), input, textarea, [tabindex="0"]'
				)
			];
			const first = items[0];
			const last = items.at(-1);
			if (event.shiftKey && document.activeElement === first) {
				event.preventDefault();
				last?.focus();
			} else if (!event.shiftKey && document.activeElement === last) {
				event.preventDefault();
				first?.focus();
			}
		}

		node.addEventListener('keydown', keepInside);
		return {
			destroy() {
				node.removeEventListener('keydown', keepInside);
				opener?.focus();
			}
		};
	}

	let formattedSummaryText = $derived.by(() => {
		if (daily) return daily.text;
		const modeHeader = isDaily
			? t('share.textDaily', { date: challengeDate ?? '' })
			: t('share.textHeader', { type: labelChallengeType(challengeType, locale) });
		return [
			modeHeader,
			t('share.textScore', { score: totalScore }),
			t('share.textAccuracy', { accuracy: formatPercent(Math.round(accuracy), locale) }),
			t('share.textTime', { time: formatSeconds(totalTimeSeconds, locale) }),
			t('share.textRank', { rank: labelRank(logicRank, locale) }),
			'',
			t('share.textChallenge', { url: shareUrl })
		].join('\n');
	});

	async function copyLink() {
		try {
			await navigator.clipboard.writeText(shareUrl);
			linkCopied = true;
			setTimeout(() => (linkCopied = false), 2500);
			analytics.track('result_shared', {
				session_id: sessionId,
				platform: 'clipboard_link',
				score: totalScore,
				share_id: analyticsShareId ?? publicId
			});
		} catch {
			/* ignore */
		}
	}

	async function copyTextSummary() {
		try {
			await navigator.clipboard.writeText(formattedSummaryText);
			copyFailed = false;
			textCopied = true;
			setTimeout(() => (textCopied = false), 2500);
			analytics.track('result_shared', {
				session_id: sessionId,
				platform: 'clipboard_text',
				score: totalScore,
				share_id: analyticsShareId ?? publicId
			});
		} catch {
			// The daily grid has no text box to select from until copying fails.
			copyFailed = true;
		}
	}

	// The card image is fetched while the dialog is open, not on click: navigator.share() must
	// run inside the user's gesture.
	let cardFile = $state<File | null>(null);

	async function loadCardFile(id: string, signal: AbortSignal) {
		const name = `tarkana-${id}.png`;
		const probe = new File([], name, { type: 'image/png' });
		if (!navigator.canShare?.({ files: [probe] })) return;
		try {
			const response = await fetch(`/api/og/share/${id}.png`, { signal });
			if (!response.ok) return;
			cardFile = new File([await response.blob()], name, { type: 'image/png' });
		} catch {
			// Text-only sharing still works.
		}
	}

	$effect(() => {
		if (!isOpen) return;
		const controller = new AbortController();
		void loadCardFile(publicId, controller.signal);
		return () => {
			controller.abort();
			cardFile = null;
		};
	});

	async function handleNativeShare() {
		if (typeof navigator !== 'undefined' && navigator.share) {
			try {
				const withCard = cardFile ? { files: [cardFile], text: formattedSummaryText } : null;
				await navigator.share(
					withCard && navigator.canShare(withCard)
						? // Both texts already end with the link; many apps drop `url` next to a file.
							{ title: t('share.resultTitle'), ...withCard }
						: {
								title: t('share.resultTitle'),
								text: formattedSummaryText,
								// The daily text already ends with the link.
								...(daily ? {} : { url: shareUrl })
							}
				);
				analytics.track('result_shared', {
					session_id: sessionId,
					platform: 'native_share',
					score: totalScore,
					share_id: analyticsShareId ?? publicId
				});
				return;
			} catch {
				/* ignore */
			}
		}
		await copyLink();
	}

	function handleSocialClick(platform: 'twitter' | 'whatsapp' | 'linkedin') {
		analytics.track('result_shared', {
			session_id: sessionId,
			platform,
			score: totalScore,
			share_id: analyticsShareId ?? publicId
		});
	}

	function handleKeyDown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			onClose();
		}
	}
</script>

<svelte:window onkeydown={handleKeyDown} />

{#if isOpen}
	<div
		use:manageFocus
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
		role="dialog"
		aria-modal="true"
		aria-labelledby="share-modal-title"
	>
		<div
			class="relative max-h-full w-full max-w-lg overflow-y-auto border-[3px] border-[var(--color-border)] bg-[#fffdfa] p-6 shadow-[8px_8px_0px_#1c1917]"
		>
			<!-- Close button -->
			<button
				type="button"
				class="absolute end-4 top-4 flex h-8 w-8 items-center justify-center border-2 border-[var(--color-border)] bg-white text-lg font-black hover:bg-neutral-100"
				onclick={onClose}
				aria-label={t('share.closeDialog')}
			>
				<Icon name="cross" />
			</button>

			<header class="mb-4 pe-8">
				<h2 id="share-modal-title" class="text-2xl font-black text-[var(--color-foreground)]">
					{t('share.shareModalTitle')}
				</h2>
				<p class="mt-1 text-sm font-bold text-[var(--color-muted)]">
					{t('share.shareModalSubtitle')}
				</p>
			</header>

			<div class="grid grid-cols-1 gap-4">
				<!-- Share Link Input -->
				<div>
					<label
						for="share-link-input"
						class="mb-1 block text-xs font-black text-[var(--color-muted)] uppercase"
					>
						{t('share.copyLink')}
					</label>
					<div class="flex flex-wrap gap-2">
						<input
							id="share-link-input"
							type="text"
							readonly
							value={shareUrl}
							dir="ltr"
							class="min-w-40 flex-1 border-2 border-[var(--color-border)] bg-neutral-50 px-3 py-2 text-sm font-bold select-all"
						/>
						<Button onclick={copyLink} variant="secondary">
							{linkCopied ? t('share.copied') : t('share.copyLink')}
						</Button>
					</div>
				</div>

				{#if dailyStatus === 'plain'}
					<!-- Formatted Text Summary Box -->
					<div>
						<label
							for="share-text-box"
							class="mb-1 block text-xs font-black text-[var(--color-muted)] uppercase"
						>
							{t('share.textSummaryLabel')}
						</label>
						<div class="relative">
							<textarea
								id="share-text-box"
								readonly
								rows="5"
								value={formattedSummaryText}
								class="w-full resize-none border-2 border-[var(--color-border)] bg-neutral-50 p-3 font-mono text-xs font-bold select-all"
							></textarea>
							<div class="mt-1 flex justify-end">
								<Button onclick={copyTextSummary} variant="primary">
									{textCopied ? t('share.copied') : t('share.copyText')}
								</Button>
							</div>
						</div>
					</div>
				{:else}
					<div bind:this={dailySection} tabindex="-1">
						<p class="mb-1 text-xs font-black text-[var(--color-muted)] uppercase">
							{t('share.textSummaryLabel')}
						</p>
						{#if dailyStatus === 'loading'}
							<p role="status" class="text-sm font-bold">{t('share.grid.loading')}</p>
						{:else if dailyStatus === 'failed'}
							<p role="alert" class="mb-2 text-sm font-bold text-red-700">
								{t('share.grid.failed')}
							</p>
							<Button onclick={retryDaily} variant="secondary">{t('share.grid.retry')}</Button>
						{:else if daily}
							<DailySharePreview share={daily} />
							<div class="mt-2 flex justify-end">
								<Button onclick={copyTextSummary} variant="primary">
									{textCopied ? t('share.copied') : t('share.copyText')}
								</Button>
							</div>
							<p role="status" class="sr-only">{textCopied ? t('share.copied') : ''}</p>
							{#if copyFailed}
								<p role="alert" class="mt-2 text-sm font-bold text-red-700">
									{t('share.grid.copyFailed')}
								</p>
								<textarea
									readonly
									rows="6"
									dir="auto"
									value={daily.text}
									aria-label={t('share.textSummaryLabel')}
									onfocus={(event) => event.currentTarget.select()}
									class="mt-1 w-full resize-none border-2 border-[var(--color-border)] bg-neutral-50 p-3 font-mono text-xs font-bold"
								></textarea>
							{/if}
						{/if}
					</div>
				{/if}

				<!-- Social Sharing Intents Row -->
				<div>
					<p class="mb-2 text-xs font-black text-[var(--color-muted)] uppercase">
						{t('share.directShare')}
					</p>
					<div class="flex flex-wrap gap-2">
						{#if dailyStatus === 'plain' || dailyStatus === 'ready'}
							<a
								href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(formattedSummaryText)}`}
								target="_blank"
								rel="noopener noreferrer"
								onclick={() => handleSocialClick('twitter')}
								class="inline-flex items-center gap-1.5 border-2 border-[var(--color-border)] bg-black px-3 py-2 text-xs font-black !text-white hover:bg-neutral-800"
							>
								<span>𝕏</span>
								{t('share.shareOnX')}
							</a>
							<a
								href={`https://api.whatsapp.com/send?text=${encodeURIComponent(formattedSummaryText)}`}
								target="_blank"
								rel="noopener noreferrer"
								onclick={() => handleSocialClick('whatsapp')}
								class="inline-flex items-center gap-1.5 border-2 border-[var(--color-border)] bg-[#25D366] px-3 py-2 text-xs font-black text-black hover:bg-[#1ebe5b]"
							>
								<Icon name="chat" />
								{t('share.shareOnWhatsApp')}
							</a>
						{/if}
						<a
							href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`}
							target="_blank"
							rel="noopener noreferrer"
							onclick={() => handleSocialClick('linkedin')}
							class="inline-flex items-center gap-1.5 border-2 border-[var(--color-border)] bg-[#0a66c2] px-3 py-2 text-xs font-black !text-white hover:bg-[#004182]"
						>
							<span>in</span>
							{t('share.shareOnLinkedIn')}
						</a>
						<a
							href={`/api/og/share/${publicId}.png?download=1`}
							class="inline-flex items-center gap-1.5 border-2 border-[var(--color-border)] bg-white px-3 py-2 text-xs font-black text-[var(--color-foreground)] shadow-[2px_2px_0px_#1c1917] hover:bg-neutral-50"
						>
							<Icon name="image" />
							{t('share.downloadCard')}
						</a>
						{#if canNativeShare && (dailyStatus === 'plain' || dailyStatus === 'ready')}
							<button
								type="button"
								onclick={handleNativeShare}
								class="inline-flex items-center gap-1.5 border-2 border-[var(--color-border)] bg-[var(--color-accent)] px-3 py-2 text-xs font-black text-black hover:opacity-90"
							>
								{t('share.moreOptions')}
							</button>
						{/if}
					</div>
				</div>

				{#if challengeType === 'standard' || challengeType === 'quick'}
					<div
						class="border-2 border-[var(--color-border)] bg-[var(--color-warning-subtle,#fef3c7)] p-3"
					>
						<div class="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
							<div>
								<p class="text-xs font-black text-[var(--color-foreground)] uppercase">
									{t('duel.promoTitle')}
								</p>
								<p class="text-xs font-medium text-[var(--color-foreground)]">
									{t('duel.promoBody')}
								</p>
							</div>
							<Button variant="primary" onclick={createDuelAndNavigate} disabled={creatingDuel}>
								{creatingDuel ? t('duel.creatingShort') : t('duel.createInvite')}
							</Button>
						</div>
						{#if duelFailed}
							<p role="alert" class="mt-2 text-sm font-bold text-red-700">
								{t('duel.createFailed')}
							</p>
						{/if}
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}
