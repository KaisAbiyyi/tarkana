<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { getI18nContext } from '$lib/i18n/context';
	import type { ApiResponse } from '$lib/shared/types/api';
	import Button from '$lib/components/primitives/Button.svelte';

	/** Finishes a round whose answers are all saved but which never reached its result. */
	let { sessionId }: { sessionId: string } = $props();
	const { t } = getI18nContext();

	let errorMessage = $state<string | null>(null);

	async function finish(): Promise<void> {
		errorMessage = null;
		try {
			const response = await fetch('/api/challenge/finish', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ sessionId })
			});
			const payload = (await response.json()) as ApiResponse<{ duelPublicId?: string }>;
			if (!payload.ok) {
				errorMessage = payload.error.message;
				return;
			}
			const { duelPublicId } = payload.data;
			await goto(duelPublicId ? `/duel/${duelPublicId}` : `/result/${sessionId}`);
		} catch {
			errorMessage = t('arena.connectionLost');
		}
	}

	onMount(() => void finish());
</script>

<div class="grid gap-4">
	{#if errorMessage}
		<p
			class="border-2 border-[var(--color-border)] bg-[var(--color-danger)] p-3 font-bold text-white"
			role="alert"
		>
			{errorMessage}
		</p>
		<Button size="lg" class="w-full" onclick={finish}>{t('common.tryAgain')}</Button>
	{:else}
		<p class="text-xl font-black" role="status">{t('arena.finishing')}</p>
	{/if}
</div>
