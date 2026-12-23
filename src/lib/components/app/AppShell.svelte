<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import type { ProfileSummary } from '$lib/shared/types/auth';
	import Badge from '$lib/components/primitives/Badge.svelte';
	import RankBadge from '$lib/components/primitives/RankBadge.svelte';
	import LanguageSelector from '$lib/components/app/LanguageSelector.svelte';
	import BrandLogo from '$lib/components/app/BrandLogo.svelte';
	import { getI18nContext } from '$lib/i18n/context';

	type Props = {
		children?: Snippet;
		profile?: ProfileSummary | null;
		section?: 'app' | 'admin';
		headerStatus?: Snippet;
	};

	let { children, profile = null, section = 'app', headerStatus }: Props = $props();
	const { t } = getI18nContext();

	const appLinks = [
		{ href: '/dashboard', label: t('nav.dashboard') },
		{ href: '/daily', label: t('label.daily') },
		{ href: '/challenge', label: t('nav.challenge') },
		{ href: '/history', label: t('nav.history') },
		{ href: '/leaderboard', label: t('nav.leaderboard') },
		{ href: '/profile', label: t('nav.profile') }
	] as const;

	const guestLinks = [
		{ href: '/daily', label: t('label.daily') },
		{ href: '/challenge', label: t('nav.challenge') },
		{ href: '/leaderboard', label: t('nav.leaderboard') }
	] as const;

	const adminLinks = [
		{ href: '/admin', label: t('nav.overview') },
		{ href: '/admin/categories', label: t('nav.categories') },
		{ href: '/admin/question-rules', label: t('nav.rules') },
		{ href: '/admin/challenge-configs', label: t('nav.configs') },
		{ href: '/admin/sessions', label: t('nav.sessions') }
	] as const;

	let links = $derived(section === 'admin' ? adminLinks : profile ? appLinks : guestLinks);
	let activePath = $derived(page.url.pathname);
	let menuOpen = $state(false);

	$effect(() => {
		// Close menu when path changes
		if (activePath) {
			menuOpen = false;
		}
	});
</script>

<div class="min-h-screen pb-10">
	<a class="sr-only focus:not-sr-only" href="#main-content">{t('common.skipToContent')}</a>
	<header
		data-nav={!profile ? 'guest' : profile.role === 'admin' ? 'admin' : 'account'}
		class="sticky top-0 z-30 border-b-[3px] border-[var(--color-border)] bg-white/95 backdrop-blur"
	>
		<div
			class="page-shell header-row flex flex-wrap items-center justify-between gap-3 py-3 inline-nav:grid inline-nav:grid-cols-[auto_1fr_auto] inline-nav:gap-3"
		>
			<div class="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:gap-3 inline-nav:flex-nowrap">
				<BrandLogo
					href={resolve(profile ? '/dashboard' : '/')}
					size="sm"
					text="Tarkana"
					label="Tarkana"
				/>
				{#if section === 'admin'}
					<Badge tone="warning">{t('common.admin')}</Badge>
				{:else if profile?.rank && profile.rank !== 'Unranked'}
					<!-- Icon only on phones and laptops; screen readers still get the rank name. -->
					<RankBadge
						rank={profile.rank}
						class="max-[479px]:[&>span]:sr-only min-[1280px]:max-[1535px]:[&>span]:sr-only"
					/>
				{:else if !profile}
					<!-- Tighter on phones so long translations still share the row with the streak. -->
					<span class="max-sm:[&>*]:px-1.5 max-sm:[&>*]:text-[0.625rem]">
						<Badge tone="neutral">{t('challenge.guestMode')}</Badge>
					</span>
				{/if}
				{@render headerStatus?.()}
			</div>

			<button
				class="grid h-10 w-10 place-items-center border-2 border-[var(--color-border)] bg-white inline-nav:hidden"
				onclick={() => (menuOpen = !menuOpen)}
				aria-expanded={menuOpen}
				aria-label={t('nav.toggle')}
			>
				<svg class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
					{#if menuOpen}
						<path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
					{:else}
						<path stroke-linecap="round" stroke-linejoin="round" d="M4 6h16M4 12h16M4 18h16" />
					{/if}
				</svg>
			</button>

			<div class={`w-full inline-nav:contents ${menuOpen ? 'block' : 'hidden'}`}>
				<nav
					class="flex flex-col gap-2 pt-2 inline-nav:flex-row inline-nav:items-center inline-nav:gap-1 inline-nav:pt-0"
					aria-label={section === 'admin' ? t('nav.adminLabel') : t('nav.appLabel')}
				>
					{#each links as link (link.href)}
						{@const isActive =
							activePath === link.href ||
							(link.href !== '/dashboard' && activePath.startsWith(link.href))}
						<a
							class={`border-2 px-3 py-2 text-sm font-black no-underline transition-transform hover:-translate-y-0.5 inline-nav:px-2 inline-nav:whitespace-nowrap ${
								isActive
									? 'border-[var(--color-border)] bg-[var(--color-primary)] text-black shadow-[var(--shadow-hard-sm)]'
									: 'border-transparent bg-transparent text-[var(--color-muted)] hover:border-[var(--color-border)] hover:bg-[var(--color-paper)] hover:text-black'
							}`}
							href={resolve(link.href)}
							aria-current={isActive ? 'page' : undefined}
						>
							{link.label}
						</a>
					{/each}
					{#if profile?.role === 'admin' && section !== 'admin'}
						<a
							class="border-2 border-[var(--color-border)] bg-[var(--color-primary)] px-3 py-2 text-sm font-black no-underline inline-nav:px-2 inline-nav:whitespace-nowrap"
							href={resolve('/admin')}
						>
							{t('common.admin')}
						</a>
					{/if}
				</nav>

				<div
					class="mt-4 flex flex-col gap-3 border-t-2 border-[var(--color-border)] pt-4 inline-nav:mt-0 inline-nav:flex-row inline-nav:items-center inline-nav:justify-end inline-nav:border-none inline-nav:pt-0"
				>
					<LanguageSelector />
					{#if profile}
						<div
							class="min-w-0 leading-tight inline-nav:border-l-[3px] inline-nav:border-[var(--color-border)] inline-nav:pl-3"
							aria-label={t('nav.profileSummary')}
						>
							<p
								class="truncate text-sm font-black inline-nav:max-w-36"
								title={profile.displayName}
							>
								{profile.displayName}
							</p>
							<!-- Stacked when inline so the column stays narrow beside the navigation. -->
							<div
								class="mt-1 flex items-center gap-2 inline-nav:mt-0 inline-nav:flex-col inline-nav:items-start inline-nav:gap-0 inline-nav:whitespace-nowrap"
							>
								{#if profile.rank !== 'Unranked'}
									<p class="text-xs font-bold text-[var(--color-muted)]">
										{t('common.logicRating')}
										{profile.rating}
									</p>
									<span
										class="text-xs text-[var(--color-muted)] inline-nav:hidden"
										aria-hidden="true">&middot;</span
									>
								{/if}
								<form method="POST" action="/auth/logout" class="inline">
									<button
										type="submit"
										class="text-xs font-bold text-[var(--color-muted)] underline hover:text-black focus-visible:text-black"
										>{t('nav.logout')}</button
									>
								</form>
							</div>
						</div>
					{:else}
						<div
							class="flex items-center gap-2 inline-nav:border-l-[3px] inline-nav:border-[var(--color-border)] inline-nav:pl-3 inline-nav:whitespace-nowrap"
						>
							<a
								href={resolve('/auth/login')}
								class="border-2 border-transparent px-3 py-1.5 text-xs font-black no-underline hover:border-[var(--color-border)] hover:bg-[var(--color-paper)]"
							>
								{t('nav.login')}
							</a>
							<a
								href={resolve('/auth/register')}
								class="border-2 border-[var(--color-border)] bg-[var(--color-primary)] px-3 py-1.5 text-xs font-black no-underline shadow-[var(--shadow-hard-sm)] hover:-translate-y-0.5"
							>
								{t('nav.register')}
							</a>
						</div>
					{/if}
				</div>
			</div>
		</div>
	</header>

	<main id="main-content" class="page-shell py-8 md:py-10">
		{@render children?.()}
	</main>
</div>

<style>
	/* Signed-in headers carry too much for the 1200px content column, so they use the viewport. */
	@media (min-width: 1280px) {
		header:not([data-nav='guest']) .header-row {
			width: min(1664px, calc(100% - 32px));
		}

		/* Narrower than the longest option; the closed select shows an ellipsis instead. */
		header:not([data-nav='guest']) :global(.language-selector select) {
			width: 7rem;
			padding-inline: 0.5rem 0.25rem;
			text-overflow: ellipsis;
		}
	}

	/* Keeps the logo, badge, streak and menu button on one row at 320px. */
	@media (max-width: 359px) {
		header :global(.brand-logo__text) {
			display: none;
		}
	}
</style>
