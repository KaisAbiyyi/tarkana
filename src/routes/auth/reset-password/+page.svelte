<script lang="ts">
	import { enhance } from '$app/forms';
	import type { ActionData, PageData } from './$types';
	import AuthShell from '$lib/components/auth/AuthShell.svelte';
	import AuthCard from '$lib/components/auth/AuthCard.svelte';
	import PasswordField from '$lib/components/auth/PasswordField.svelte';
	import AuthFeedback from '$lib/components/auth/AuthFeedback.svelte';
	import Button from '$lib/components/primitives/Button.svelte';
	import { getI18nContext } from '$lib/i18n/context';

	type Props = { data: PageData; form?: ActionData };

	let { data, form }: Props = $props();
	const { t } = getI18nContext();
	let f = $derived(form as any);
	let loading = $state(false);

	// Success wins: the reload after saving no longer finds the recovery grant.
	let blocked = $derived(!f?.success && (f?.expired || !data.allowed));
	let title = $derived(blocked ? t('auth.linkInvalidTitle') : t('auth.newPasswordTitle'));
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<AuthShell>
	<AuthCard {title} description={blocked || f?.success ? '' : t('auth.newPasswordDescription')}>
		{#if f?.success}
			<div class="grid gap-5">
				<AuthFeedback message={f.message} type={f.othersStillSignedIn ? 'error' : 'success'} />
				<Button href="/dashboard">{t('auth.goToDashboard')}</Button>
			</div>
		{:else if blocked}
			<div class="grid gap-5">
				<AuthFeedback message={t('auth.resetLinkInvalid')} />
				<Button href="/auth/forgot-password">{t('auth.requestNewLink')}</Button>
				<Button href="/auth/login" variant="ghost">{t('auth.backToLogin')}</Button>
			</div>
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
				<PasswordField
					label={t('auth.newPassword')}
					error={f?.passwordError}
					autocomplete="new-password"
					disabled={loading}
					required
				/>
				<Button type="submit" {loading}>
					{loading ? t('auth.saving') : t('auth.savePassword')}
				</Button>
			</form>
		{/if}
	</AuthCard>
</AuthShell>
