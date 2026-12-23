<!-- Test-only: renders AppShell in a given locale with the header streak badge. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { setI18nContext } from '$lib/i18n/context';
	import type { Locale } from '$lib/i18n';
	import type { ProfileSummary } from '$lib/shared/types/auth';
	import StreakIndicator from '$lib/components/streak/StreakIndicator.svelte';
	import AppShell from './AppShell.svelte';

	type Props = { locale: Locale; profile: ProfileSummary | null; section?: 'app' | 'admin' };

	let { locale, profile, section = 'app' }: Props = $props();
	setI18nContext(untrack(() => locale));
</script>

<!-- Only the app layout passes the streak; the admin layout does not. -->
<AppShell {profile} {section} headerStatus={section === 'app' ? streakBadge : undefined} />

{#snippet streakBadge()}
	<StreakIndicator
		streak={{
			currentStreak: 365,
			longestStreak: 365,
			freezesAvailable: 0,
			freezesPendingUse: 0,
			completedToday: true,
			lastCompletedDate: '2026-12-22',
			state: 'safe',
			nextMilestone: null,
			rulesVersion: 1
		}}
	/>
{/snippet}
