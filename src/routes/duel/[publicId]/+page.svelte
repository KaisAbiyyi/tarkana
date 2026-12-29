<script lang="ts">
	import Icon from '$lib/components/primitives/Icon.svelte';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import type { PageData } from './$types';
	import PublicShell from '$lib/components/app/PublicShell.svelte';
	import Button from '$lib/components/primitives/Button.svelte';
	import Badge from '$lib/components/primitives/Badge.svelte';
	import Card from '$lib/components/primitives/Card.svelte';
	import {
		formatPercent,
		formatSeconds,
		labelChallengeType
	} from '$lib/shared/presentation/format';
	import { getI18nContext } from '$lib/i18n/context';
	import { analytics } from '$lib/client/analytics';
	import { clearFreshDailyStart, markFreshDailyStart } from '$lib/client/fresh-daily-start';

	type Props = {
		data: PageData;
	};

	let { data }: Props = $props();
	const { locale, t } = getI18nContext();

	let duelView = $derived(data.duelView);
	let appOrigin = $derived(data.appOrigin);
	let isPreGame = $derived(duelView.state === 'pre_game');

	let duelPageUrl = $derived(`${appOrigin}/duel/${duelView.publicId}`);
	let ogImageUrl = $derived(`${appOrigin}/api/og/duel/${duelView.publicId}.png`);

	let pageTitle = $derived(
		isPreGame
			? t('duelPage.metaTitleInvite', { name: duelView.creatorDisplayName })
			: t('duelPage.metaTitleResults')
	);

	let pageDescription = $derived(
		isPreGame
			? t('duelPage.metaDescInvite', { name: duelView.creatorDisplayName })
			: t('duelPage.metaDescResults')
	);

	let accepting = $state(false);
	let acceptError = $state<string | null>(null);
	let copied = $state(false);
	let revoking = $state(false);
	let revoked = $state(false);

	onMount(() => {
		let referrer = 'direct';
		try {
			if (document.referrer) {
				referrer = new URL(document.referrer, window.location.href).hostname;
			}
		} catch {
			/* ignore */
		}

		analytics.track('duel_viewed', {
			duel_id: data.analyticsDuelId,
			state: duelView.state,
			challenge_type: duelView.sourceChallengeType,
			referrer
		});
	});

	async function handleAccept() {
		accepting = true;
		acceptError = null;

		try {
			analytics.track('duel_accepted', {
				duel_id: data.analyticsDuelId,
				challenge_type: duelView.sourceChallengeType
			});

			const response = await fetch('/api/duel/accept', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ publicId: duelView.publicId })
			});

			const result = await response.json();

			if (!response.ok || !result.ok) {
				acceptError = result.error?.message || t('duelPage.acceptFailed');
				accepting = false;
				return;
			}

			const sessionId = result.data.sessionId;
			// A resumed attempt was not started just now, so it keeps the dialog.
			if (result.data.status === 'started') markFreshDailyStart(sessionId);
			await goto(`/challenge?session=${sessionId}`);
		} catch {
			acceptError = t('duelPage.acceptNetworkError');
			accepting = false;
		} finally {
			// The arena reads the hint on mount; drop it if the navigation never got there.
			clearFreshDailyStart();
		}
	}

	async function handleCopyLink() {
		try {
			await navigator.clipboard.writeText(duelPageUrl);
			copied = true;
			analytics.track('duel_link_copied', {
				duel_id: data.analyticsDuelId
			});
			setTimeout(() => {
				copied = false;
			}, 2500);
		} catch {
			copied = false;
		}
	}

	async function handleRevoke() {
		if (!confirm(t('duelPage.revokeConfirm'))) {
			return;
		}

		revoking = true;
		try {
			const res = await fetch('/api/duel/revoke', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ publicId: duelView.publicId })
			});
			const result = await res.json();
			if (res.ok && result.ok) {
				revoked = true;
			} else {
				alert(result.error?.message || t('duelPage.revokeFailed'));
			}
		} catch {
			alert(t('duelPage.revokeNetworkError'));
		} finally {
			revoking = false;
		}
	}
</script>

<svelte:head>
	<title>{pageTitle}</title>
	<meta name="description" content={pageDescription} />

	<!-- OpenGraph / Facebook -->
	<meta property="og:type" content="website" />
	<meta property="og:title" content={pageTitle} />
	<meta property="og:description" content={pageDescription} />
	<meta property="og:image" content={ogImageUrl} />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:image:type" content="image/png" />
	<meta property="og:url" content={duelPageUrl} />

	<!-- Twitter -->
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={pageTitle} />
	<meta name="twitter:description" content={pageDescription} />
	<meta name="twitter:image" content={ogImageUrl} />
</svelte:head>

<PublicShell>
	<div class="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
		<div class="grid grid-cols-1 gap-8">
			{#if duelView.state === 'pre_game'}
				<!-- Pre-Game Blind Duel Invitation View -->
				{@const preGame = duelView}

				<header class="grid gap-3">
					<div class="flex flex-wrap items-center gap-2">
						<Badge tone="accent">
							{t('duelPage.typeBadge', {
								type: labelChallengeType(preGame.sourceChallengeType, locale)
							})}
						</Badge>
						<Badge tone="neutral">
							{t('duelPage.puzzleCount', { count: preGame.totalQuestions })}
						</Badge>
						{#if preGame.isExpired}
							<Badge tone="accent">{t('duelPage.expiredBadge')}</Badge>
						{/if}
					</div>

					<h1 class="text-3xl font-black tracking-tight text-[var(--color-foreground)] sm:text-4xl">
						{#if preGame.isCreator}
							{t('duelPage.shareReady')}
						{:else}
							{t('duel.invitedYou', { name: preGame.creatorDisplayName })}
						{/if}
					</h1>

					<p class="text-base font-medium text-[var(--color-muted)]">
						{t('duelPage.subtitle')}
					</p>
				</header>

				<!-- Blind Duel Secrecy Notice Box -->
				<div
					class="border-3 border-[var(--color-border)] bg-[var(--color-warning-subtle,#fef3c7)] p-4 shadow-[4px_4px_0_0_var(--color-border)]"
				>
					<div class="flex items-start gap-3">
						<span class="text-2xl" aria-hidden="true"><Icon name="lock" /></span>
						<div>
							<h2
								class="text-base font-black tracking-wide text-[var(--color-foreground)] uppercase"
							>
								{t('duelPage.rulesTitle')}
							</h2>
							<p class="mt-1 text-sm text-[var(--color-foreground)]">
								{t('duel.blindNotice')}
								{t('duelPage.rulesBody')}
							</p>
						</div>
					</div>
				</div>

				<!-- Action / Acceptance Card -->
				<Card title={t('duelPage.acceptanceTitle')} tone="accent">
					{#if preGame.isCreator}
						<div class="grid gap-4 py-2">
							<p class="text-base font-bold text-[var(--color-foreground)]">
								{t('duelPage.shareLinkPrompt')}
							</p>
							<div class="flex flex-col items-stretch gap-3 sm:flex-row">
								<input
									type="text"
									readonly
									value={duelPageUrl}
									class="flex-1 border-2 border-[var(--color-border)] bg-white px-3 py-2 font-mono text-sm text-[var(--color-foreground)] shadow-[2px_2px_0_0_var(--color-border)] select-all"
									aria-label={t('duelPage.inviteUrlLabel')}
									dir="ltr"
								/>
								<Button variant="primary" onclick={handleCopyLink}>
									{copied ? t('duelPage.linkCopied') : t('duelPage.copyInviteLink')}
								</Button>
							</div>

							<div class="mt-4 flex flex-wrap items-center gap-3">
								<Button href="/challenge" variant="secondary">{t('duelPage.playAnother')}</Button>
								{#if !revoked}
									<Button variant="ghost" onclick={handleRevoke} disabled={revoking}>
										{revoking ? t('duelPage.revoking') : t('duelPage.revokeInvitation')}
									</Button>
								{:else}
									<Badge tone="accent">{t('duelPage.invitationRevoked')}</Badge>
								{/if}
							</div>
						</div>
					{:else if preGame.hasAttemptInProgress}
						<div class="grid gap-4 py-2">
							<p class="text-base font-bold text-[var(--color-foreground)]">
								{t('duelPage.attemptInProgress')}
							</p>
							{#if acceptError}
								<div
									class="border-2 border-[var(--color-accent,#dc2626)] bg-red-50 p-3 text-sm font-bold text-[var(--color-accent,#dc2626)]"
								>
									{acceptError}
								</div>
							{/if}
							<div>
								<Button variant="primary" onclick={handleAccept} disabled={accepting}>
									{accepting ? t('duelPage.resuming') : t('duelPage.resumeAttempt')}
								</Button>
							</div>
						</div>
					{:else if preGame.isExpired}
						<div class="grid gap-4 py-2">
							<p class="text-base font-bold text-[var(--color-accent,#dc2626)]">
								{t('duel.expired')}
							</p>
							<p class="text-sm text-[var(--color-muted)]">
								{t('duelPage.expiryExplain')}
							</p>
							<div>
								<Button href="/challenge" variant="primary">{t('duelPage.startSolo')}</Button>
							</div>
						</div>
					{:else}
						<div class="grid gap-4 py-2">
							{#if acceptError}
								<div
									class="border-2 border-[var(--color-accent,#dc2626)] bg-red-50 p-3 text-sm font-bold text-[var(--color-accent,#dc2626)]"
								>
									{acceptError}
								</div>
							{/if}

							<p class="text-sm text-[var(--color-muted)]">
								{t('duelPage.acceptNotice')}
							</p>

							<div>
								<Button variant="primary" onclick={handleAccept} disabled={accepting}>
									{accepting ? t('duelPage.starting') : t('duel.acceptCta')}
								</Button>
							</div>
						</div>
					{/if}
				</Card>
			{:else}
				<!-- Completed Head-to-Head Comparison View -->
				{@const comp = duelView}

				<header class="grid gap-3">
					<div class="flex flex-wrap items-center gap-2">
						<Badge tone="accent">
							{t('duelPage.typeBadge', {
								type: labelChallengeType(comp.sourceChallengeType, locale)
							})}
						</Badge>
						<Badge tone="neutral">
							{t('duelPage.puzzleCount', { count: comp.totalQuestions })}
						</Badge>
					</div>

					<h1 class="text-3xl font-black tracking-tight text-[var(--color-foreground)] sm:text-4xl">
						{t('duel.comparisonTitle')}
					</h1>
				</header>

				<!-- Outcome Banner (if participant) -->
				{#if comp.userParticipant && comp.outcome}
					{@const outcome = comp.outcome}
					<div
						class="border-3 border-[var(--color-border)] p-6 shadow-[6px_6px_0_0_var(--color-border)] {outcome ===
						'win'
							? 'bg-[#dcfce7]'
							: outcome === 'loss'
								? 'bg-[#fee2e2]'
								: 'bg-[#fef3c7]'}"
					>
						<div class="flex items-center gap-4">
							<span class="text-4xl" aria-hidden="true">
								<Icon name={outcome === 'win' ? 'trophy' : outcome === 'loss' ? 'swords' : 'tie'} />
							</span>
							<div>
								<h2 class="text-2xl font-black text-[var(--color-foreground)] uppercase">
									{outcome === 'win'
										? t('duel.victory')
										: outcome === 'loss'
											? t('duel.defeat')
											: t('duel.draw')}
								</h2>
								<p class="mt-1 text-sm font-bold text-[var(--color-foreground)]">
									{#if outcome === 'win'}
										{t('duelPage.winBody', { name: comp.creatorDisplayName })}
									{:else if outcome === 'loss'}
										{t('duelPage.lossBody', { name: comp.creatorDisplayName })}
									{:else}
										{t('duelPage.drawBody', { name: comp.creatorDisplayName })}
									{/if}
								</p>
							</div>
						</div>
					</div>
				{/if}

				<!-- Head-to-Head Side-by-Side Cards -->
				<div class="grid grid-cols-1 gap-6 md:grid-cols-2">
					<!-- Challenger Card -->
					<Card
						title={t('duelPage.challengerTitle', { name: comp.creatorDisplayName })}
						tone="accent"
					>
						<div class="grid gap-4">
							<div>
								<p class="text-xs font-black text-[var(--color-muted)] uppercase">
									{t('duelPage.reasoningScore')}
								</p>
								<p class="text-5xl font-black text-[var(--color-foreground)]">
									{comp.creatorScore}
								</p>
							</div>

							<div class="grid grid-cols-2 gap-3">
								<div class="border-2 border-[var(--color-border)] bg-white p-3">
									<p class="text-xs font-black text-[var(--color-muted)] uppercase">
										{t('duelPage.accuracy')}
									</p>
									<p class="text-xl font-black text-[var(--color-foreground)]">
										{formatPercent(comp.creatorAccuracy, locale)}
									</p>
								</div>
								<div class="border-2 border-[var(--color-border)] bg-white p-3">
									<p class="text-xs font-black text-[var(--color-muted)] uppercase">
										{t('duelPage.totalTime')}
									</p>
									<p class="text-xl font-black text-[var(--color-foreground)]">
										{formatSeconds(comp.creatorTotalTimeSeconds, locale)}
									</p>
								</div>
							</div>

							<!-- Question Outcome Tiles -->
							<div>
								<p class="mb-2 text-xs font-black text-[var(--color-muted)] uppercase">
									{t('duelPage.puzzleOutcomes')}
								</p>
								<div class="flex flex-wrap gap-2">
									{#each comp.creatorQuestions as q (q.orderIndex)}
										<div
											class="flex h-9 w-9 items-center justify-center border-2 border-[var(--color-border)] text-sm font-black shadow-[2px_2px_0_0_var(--color-border)] {q.isCorrect
												? 'bg-green-500 text-white'
												: 'bg-red-500 text-white'}"
											role="img"
											title={t(q.isCorrect ? 'duelPage.tileCorrect' : 'duelPage.tileIncorrect', {
												number: q.orderIndex + 1
											})}
											aria-label={t(
												q.isCorrect ? 'duelPage.tileCorrect' : 'duelPage.tileIncorrect',
												{
													number: q.orderIndex + 1
												}
											)}
										>
											<Icon name={q.isCorrect ? 'check' : 'cross'} />
										</div>
									{/each}
								</div>
							</div>
						</div>
					</Card>

					<!-- Participant Card -->
					{#if comp.userParticipant}
						{@const p = comp.userParticipant}
						<Card title={t('duelPage.yourResultTitle', { name: p.displayName })} tone="default">
							<div class="grid gap-4">
								<div>
									<p class="text-xs font-black text-[var(--color-muted)] uppercase">
										{t('duelPage.reasoningScore')}
									</p>
									<p class="text-5xl font-black text-[var(--color-foreground)]">{p.score ?? 0}</p>
								</div>

								<div class="grid grid-cols-2 gap-3">
									<div class="border-2 border-[var(--color-border)] bg-white p-3">
										<p class="text-xs font-black text-[var(--color-muted)] uppercase">
											{t('duelPage.accuracy')}
										</p>
										<p class="text-xl font-black text-[var(--color-foreground)]">
											{formatPercent(p.accuracy ?? 0, locale)}
										</p>
									</div>
									<div class="border-2 border-[var(--color-border)] bg-white p-3">
										<p class="text-xs font-black text-[var(--color-muted)] uppercase">
											{t('duelPage.totalTime')}
										</p>
										<p class="text-xl font-black text-[var(--color-foreground)]">
											{formatSeconds(p.totalTimeSeconds ?? 0, locale)}
										</p>
									</div>
								</div>

								<div class="border-2 border-[var(--color-border)] bg-[var(--color-background)] p-3">
									<p class="text-xs font-bold text-[var(--color-muted)]">
										{t('duelPage.unrated')}
									</p>
								</div>
							</div>
						</Card>
					{:else}
						<Card title={t('duelPage.inviteOthersTitle')} tone="default">
							<div class="grid gap-4">
								<p class="text-sm text-[var(--color-muted)]">
									{t('duelPage.inviteOthersBody')}
								</p>
								<div>
									<Button variant="primary" onclick={handleCopyLink}>
										{copied ? t('duelPage.linkCopied') : t('duelPage.copyDuelLink')}
									</Button>
								</div>
							</div>
						</Card>
					{/if}
				</div>

				<!-- Head-to-Head Puzzle Outcome Matrix -->
				{#if comp.questionMatrix && comp.questionMatrix.length > 0}
					<Card title={t('duelPage.breakdownTitle')} tone="default">
						<div class="grid grid-cols-1 gap-3">
							<p class="text-xs font-bold text-[var(--color-muted)]">
								{t('duelPage.breakdownNote')}
							</p>
							<div class="overflow-x-auto">
								<table
									class="w-full border-collapse text-start"
									aria-label={t('duelPage.matrixLabel')}
								>
									<thead>
										<tr class="border-b-2 border-[var(--color-border)]">
											<th class="px-3 py-2 text-xs font-black text-[var(--color-muted)] uppercase"
												>{t('duelPage.colPuzzle')}</th
											>
											<th class="px-3 py-2 text-xs font-black text-[var(--color-muted)] uppercase">
												{t('duelPage.colChallenger', { name: comp.creatorDisplayName })}
											</th>
											{#if comp.userParticipant}
												<th
													class="px-3 py-2 text-xs font-black text-[var(--color-muted)] uppercase"
												>
													{t('duelPage.colYou', { name: comp.userParticipant.displayName })}
												</th>
												<th
													class="px-3 py-2 text-end text-xs font-black text-[var(--color-muted)] uppercase"
												>
													{t('duelPage.pointOutcome')}
												</th>
											{/if}
										</tr>
									</thead>
									<tbody class="divide-y-2 divide-[var(--color-border)]">
										{#each comp.questionMatrix as item (item.orderIndex)}
											<tr>
												<td class="px-3 py-2.5 text-sm font-black">
													{t('duelPage.puzzleNumber', { number: item.orderIndex + 1 })}
												</td>
												<td class="px-3 py-2.5 text-sm font-bold">
													<span
														role="img"
														aria-label={t(
															item.creatorCorrect ? 'duelPage.correct' : 'duelPage.incorrect'
														)}
														class="inline-flex h-7 w-7 items-center justify-center border-2 border-[var(--color-border)] font-black shadow-[1px_1px_0_0_var(--color-border)] {item.creatorCorrect
															? 'bg-green-500 text-white'
															: 'bg-red-500 text-white'}"
													>
														<Icon name={item.creatorCorrect ? 'check' : 'cross'} />
													</span>
												</td>
												{#if comp.userParticipant}
													<td class="px-3 py-2.5 text-sm font-bold">
														{#if item.participantCorrect !== null}
															<span
																role="img"
																aria-label={t(
																	item.participantCorrect
																		? 'duelPage.correct'
																		: 'duelPage.incorrect'
																)}
																class="inline-flex h-7 w-7 items-center justify-center border-2 border-[var(--color-border)] font-black shadow-[1px_1px_0_0_var(--color-border)] {item.participantCorrect
																	? 'bg-green-500 text-white'
																	: 'bg-red-500 text-white'}"
															>
																<Icon name={item.participantCorrect ? 'check' : 'cross'} />
															</span>
														{:else}
															<span class="text-xs text-[var(--color-muted)]">—</span>
														{/if}
													</td>
													<td class="px-3 py-2.5 text-end text-xs font-black">
														{#if item.participantCorrect === null}
															<span class="text-[var(--color-muted)]">—</span>
														{:else if item.creatorCorrect && item.participantCorrect}
															<span class="text-green-700">{t('duelPage.bothSolved')}</span>
														{:else if !item.creatorCorrect && !item.participantCorrect}
															<span class="text-[var(--color-muted)]"
																>{t('duelPage.bothMissed')}</span
															>
														{:else if !item.creatorCorrect && item.participantCorrect}
															<span class="font-black text-green-600">{t('duelPage.pointYou')}</span
															>
														{:else}
															<span class="font-bold text-amber-700"
																>{t('duelPage.pointChallenger')}</span
															>
														{/if}
													</td>
												{/if}
											</tr>
										{/each}
									</tbody>
								</table>
							</div>
						</div>
					</Card>
				{/if}

				<!-- Standings Table -->
				<Card title={t('duel.standingsTitle')} tone="default">
					<div class="overflow-x-auto">
						<table
							class="w-full border-collapse text-start"
							aria-label={t('duelPage.standingsLabel')}
						>
							<thead>
								<tr class="border-b-3 border-[var(--color-border)]">
									<th class="px-3 py-2 text-xs font-black text-[var(--color-muted)] uppercase"
										>{t('duelPage.colRank')}</th
									>
									<th class="px-3 py-2 text-xs font-black text-[var(--color-muted)] uppercase"
										>{t('duelPage.colContender')}</th
									>
									<th
										class="px-3 py-2 text-end text-xs font-black text-[var(--color-muted)] uppercase"
										>{t('duelPage.colScore')}</th
									>
									<th
										class="px-3 py-2 text-end text-xs font-black text-[var(--color-muted)] uppercase"
										>{t('duelPage.accuracy')}</th
									>
									<th
										class="px-3 py-2 text-end text-xs font-black text-[var(--color-muted)] uppercase"
										>{t('duelPage.colTime')}</th
									>
								</tr>
							</thead>
							<tbody class="divide-y-2 divide-[var(--color-border)]">
								{#each comp.standings as contender, index (contender.displayName + '-' + index)}
									<tr class={contender.isCreator ? 'bg-amber-50/60' : ''}>
										<td class="px-3 py-3 text-sm font-black">
											#{index + 1}
										</td>
										<td class="px-3 py-3 text-sm font-bold">
											{contender.displayName}
											{#if contender.isCreator}
												<span
													class="ms-2 inline-block rounded border border-[var(--color-border)] bg-[var(--color-accent,#f59e0b)] px-1.5 py-0.5 text-xs font-black"
												>
													{t('duelPage.challengerTag')}
												</span>
											{/if}
										</td>
										<td class="px-3 py-3 text-end text-sm font-black">
											{contender.score}
										</td>
										<td class="px-3 py-3 text-end text-sm font-bold">
											{formatPercent(contender.accuracy, locale)}
										</td>
										<td class="px-3 py-3 text-end text-sm font-bold">
											{formatSeconds(contender.totalTimeSeconds, locale)}
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				</Card>

				<!-- Footer CTAs -->
				<div
					class="flex flex-wrap items-center justify-between gap-4 border-t-2 border-[var(--color-border)] pt-4"
				>
					<div class="flex flex-wrap items-center gap-3">
						<Button href="/challenge" variant="primary">{t('duelPage.playStandard')}</Button>
						<Button variant="secondary" onclick={handleCopyLink}>
							{copied ? t('duelPage.inviteCopied') : t('duelPage.copyDuelLink')}
						</Button>
					</div>

					{#if comp.isCreator && !revoked}
						<Button variant="ghost" onclick={handleRevoke} disabled={revoking}>
							{revoking ? t('duelPage.revoking') : t('duelPage.revokeDuel')}
						</Button>
					{/if}
				</div>
			{/if}
		</div>
	</div>
</PublicShell>
