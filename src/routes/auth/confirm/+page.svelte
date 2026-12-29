<script lang="ts">
	import { enhance } from '$app/forms';
	import type { ActionData, PageData } from './$types';
	import AuthShell from '$lib/components/auth/AuthShell.svelte';
	import AuthCard from '$lib/components/auth/AuthCard.svelte';
	import AuthFeedback from '$lib/components/auth/AuthFeedback.svelte';
	import Button from '$lib/components/primitives/Button.svelte';
	import { getI18nContext } from '$lib/i18n/context';

	type Props = { data: PageData; form?: ActionData };

	let { data, form }: Props = $props();
	const { t } = getI18nContext();
	let loading = $state(false);

	let recovery = $derived((form?.flow ?? data.flow) === 'recovery');
	let invalid = $derived(Boolean(form?.invalid) || data.status !== 'ready');
	let title = $derived(
		invalid
			? t('auth.linkInvalidTitle')
			: recovery
				? t('auth.forgotTitle')
				: t('auth.confirmLinkTitle')
	);
	let description = $derived(
		invalid ? '' : recovery ? t('auth.recoveryLinkDescription') : t('auth.confirmLinkDescription')
	);
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<AuthShell>
	<AuthCard {title} {description}>
		{#if invalid}
			<div class="grid gap-5">
				<AuthFeedback message={recovery ? t('auth.resetLinkInvalid') : t('auth.linkInvalid')} />
				<Button href={recovery ? '/auth/forgot-password' : '/auth/register'}>
					{t('auth.requestNewLink')}
				</Button>
				<Button href="/auth/login" variant="ghost">{t('auth.backToLogin')}</Button>
			</div>
		{:else if data.status === 'ready'}
			<form
				class="grid gap-5"
				method="POST"
				action="?/verify"
				use:enhance={() => {
					loading = true;
					return async ({ update }) => {
						await update();
						loading = false;
					};
				}}
			>
				<input type="hidden" name="token_hash" value={data.tokenHash} />
				<input type="hidden" name="type" value={data.type} />
				<input type="hidden" name="claimSession" value={data.claimSession ?? ''} />
				<Button type="submit" {loading}>
					{loading ? t('auth.verifying') : recovery ? t('auth.continue') : t('auth.confirmButton')}
				</Button>
			</form>
		{/if}
	</AuthCard>
</AuthShell>
