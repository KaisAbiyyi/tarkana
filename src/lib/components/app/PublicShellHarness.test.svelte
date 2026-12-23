<!-- Test-only: renders PublicShell in a given locale. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { setI18nContext } from '$lib/i18n/context';
	import type { Locale } from '$lib/i18n';
	import PublicShell from './PublicShell.svelte';

	let { locale }: { locale: Locale } = $props();
	setI18nContext(untrack(() => locale));
</script>

<PublicShell />
