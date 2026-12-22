<script lang="ts">
	import { tick } from 'svelte';
	import Button from '$lib/components/primitives/Button.svelte';
	import { getI18nContext } from '$lib/i18n/context';

	type Props = {
		sessionId: string;
		isDaily: boolean;
		onresume: () => void;
		onabandoned: () => void | Promise<void>;
	};

	let { sessionId, isDaily, onresume, onabandoned }: Props = $props();
	const { t } = getI18nContext();

	let dialogElement = $state<HTMLDivElement | null>(null);
	let confirming = $state(false);
	let loading = $state(false);
	let failed = $state(false);

	// The safe action is always the first button.
	function focusSafeAction(): void {
		dialogElement?.querySelector<HTMLButtonElement>('button')?.focus();
	}

	$effect(() => {
		// Re-run when the step changes.
		void confirming;
		tick().then(focusSafeAction);
	});

	function showStep(confirmForfeit: boolean): void {
		failed = false;
		confirming = confirmForfeit;
	}

	async function abandon(): Promise<void> {
		if (loading) return;
		loading = true;
		failed = false;
		dialogElement?.focus();

		try {
			const response = await fetch('/api/challenge/abandon', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ sessionId })
			});
			if (!response.ok) throw new Error('abandon_failed');
			// Stay busy until the parent has moved on, so it cannot be sent twice.
			await onabandoned();
		} catch {
			failed = true;
			loading = false;
			await tick();
			focusSafeAction();
		}
	}

	function onkeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			// Escape only ever steps back; it never discards or closes the session.
			event.preventDefault();
			if (confirming && !loading) showStep(false);
			return;
		}
		if (event.key !== 'Tab' || !dialogElement) return;

		const buttons = [...dialogElement.querySelectorAll<HTMLButtonElement>('button:enabled')];
		const first = buttons[0];
		const last = buttons.at(-1);
		const active = document.activeElement;
		const outside = !buttons.includes(active as HTMLButtonElement);

		if (!first || !last) {
			event.preventDefault();
			dialogElement.focus();
		} else if (event.shiftKey && (outside || active === first)) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && (outside || active === last)) {
			event.preventDefault();
			first.focus();
		}
	}
</script>

<svelte:window {onkeydown} />

<div class="resume-modal-overlay">
	<div
		bind:this={dialogElement}
		class="resume-modal"
		role="dialog"
		aria-modal="true"
		aria-labelledby="resume-title"
		aria-describedby="resume-description"
		tabindex="-1"
	>
		<h2 id="resume-title">
			{t(confirming ? 'resume.confirmTitle' : isDaily ? 'resume.dailyTitle' : 'resume.title')}
		</h2>
		<div id="resume-description">
			{#if confirming}
				<p>{t('resume.confirmBody')}</p>
			{:else if isDaily}
				<p>{t('resume.dailyBody')}</p>
				<p class="warning">{t('resume.dailyWarning')}</p>
			{:else}
				<p>{t('resume.body')}</p>
			{/if}
		</div>
		{#if failed}
			<p class="error-msg" role="alert">{t('resume.failed')}</p>
		{/if}
		<div class="resume-actions">
			{#if confirming}
				<Button onclick={() => showStep(false)} size="lg" disabled={loading}>
					{t('resume.back')}
				</Button>
				<Button onclick={abandon} size="lg" variant="danger" {loading}>
					{t('resume.confirmForfeit')}
				</Button>
			{:else}
				<Button onclick={onresume} size="lg" disabled={loading}>{t('resume.continue')}</Button>
				{#if isDaily}
					<Button onclick={() => showStep(true)} size="lg" variant="ghost">
						{t('resume.dailyForfeit')}
					</Button>
				{:else}
					<Button onclick={abandon} size="lg" variant="ghost" {loading}>
						{t('resume.discard')}
					</Button>
				{/if}
			{/if}
		</div>
	</div>
</div>

<style>
	.resume-modal-overlay {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.75);
		z-index: 1000;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 1rem;
	}

	.resume-modal {
		background: white;
		border: 4px solid var(--color-border);
		box-shadow: 8px 8px 0 var(--color-ink);
		padding: 2rem;
		max-width: 480px;
		max-height: 100%;
		overflow-y: auto;
		width: 100%;
		text-align: center;
	}

	h2 {
		font-size: 1.5rem;
		font-weight: 900;
		margin: 0 0 0.5rem;
	}

	p {
		font-weight: 700;
		color: var(--color-muted);
		margin: 0 0 1.5rem;
	}

	.warning {
		color: var(--color-ink);
		border: 2px solid var(--color-border);
		background: var(--color-paper);
		padding: 0.75rem;
	}

	.error-msg {
		color: white;
		background: var(--color-danger);
		padding: 0.5rem;
		border: 2px solid var(--color-border);
	}

	.resume-actions {
		display: grid;
		gap: 0.75rem;
	}
</style>
