<script lang="ts">
	import { enhance } from '$app/forms';
	import type { ActionData } from './$types';
	import AuthShell from '$lib/components/auth/AuthShell.svelte';
	import AuthCard from '$lib/components/auth/AuthCard.svelte';
	import AuthField from '$lib/components/auth/AuthField.svelte';
	import AuthFeedback from '$lib/components/auth/AuthFeedback.svelte';
	import Button from '$lib/components/primitives/Button.svelte';
	import { getI18nContext } from '$lib/i18n/context';

	type Props = { form?: ActionData };

	let { form }: Props = $props();
	const { t } = getI18nContext();
	let f = $derived(form as any);
	let loading = $state(false);
</script>

<svelte:head>
	<title>{t('auth.forgotTitle')}</title>
</svelte:head>

<AuthShell>
	<AuthCard title={t('auth.forgotTitle')} description={t('auth.forgotDescription')}>
		{#if f?.success}
			<AuthFeedback message={f.message} type="success" />
		{:else}
			<form
				class="grid gap-5"
				method="POST"
				use:enhance={() => {
					loading = true;
					return async ({ update }) => {
						await update({ reset: false });
						loading = false;
					};
				}}
			>
				{#if f?.message}
					<AuthFeedback message={f.message} type="error" />
				{/if}
				<AuthField
					id="email"
					name="email"
					label={t('common.email')}
					type="email"
					value={f?.email ?? ''}
					error={f?.emailError}
					autocomplete="email"
					disabled={loading}
					required
				/>
				<Button type="submit" {loading}>
					{loading ? t('auth.sending') : t('auth.sendResetLink')}
				</Button>
			</form>
		{/if}

		<p class="mt-6 text-center text-sm font-bold">
			<a
				href="/auth/login"
				class="text-[var(--color-accent-strong)] underline hover:text-[var(--color-ink)]"
				>{t('auth.backToLogin')}</a
			>
		</p>
	</AuthCard>
</AuthShell>
