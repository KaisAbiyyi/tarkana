<script lang="ts">
	import { invalidate } from '$app/navigation';
	import type { LayoutData } from './$types';
	import AppShell from '$lib/components/app/AppShell.svelte';
	import StreakIndicator from '$lib/components/streak/StreakIndicator.svelte';
	import { setStreakPublisher } from '$lib/components/streak/context';
	import type { DailyStreakDto } from '$lib/shared/types/streak';

	type Props = {
		data: LayoutData;
		children?: import('svelte').Snippet;
	};

	let { data, children }: Props = $props();

	let streak = $state<DailyStreakDto | null | undefined>(undefined);
	let resetAt = $state<number | null>(null);

	setStreakPublisher((latest) => (streak = latest));

	$effect(() => {
		let stale = false;
		Promise.resolve(data.headerStreak).then(
			(header) => {
				if (stale) return;
				streak = header?.streak ?? null;
				resetAt = header ? Date.now() + header.secondsUntilReset * 1000 : null;
			},
			() => {
				if (!stale) streak = null;
			}
		);
		return () => {
			stale = true;
		};
	});

	// Refresh streak data once the UTC day rolls over while the page is open.
	$effect(() => {
		const deadline = resetAt;
		if (deadline === null) return;
		const check = () => {
			if (Date.now() < deadline + 1000) return;
			resetAt = null;
			void invalidate('tarkana:streak');
		};
		const timer = setInterval(check, 1000);
		document.addEventListener('visibilitychange', check);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', check);
		};
	});
</script>

<AppShell profile={data.profile}>
	{#snippet headerStatus()}
		<StreakIndicator {streak} />
	{/snippet}
	{@render children?.()}
</AppShell>
