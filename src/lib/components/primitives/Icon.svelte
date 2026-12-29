<script lang="ts">
	import { ICON_PATHS, type IconName } from '$lib/shared/constants/icons';

	/** Always decorative: the text or label beside it carries the meaning. */
	let { name, class: className = '' }: { name: IconName; class?: string } = $props();
</script>

<svg
	viewBox="0 0 24 24"
	width="1em"
	height="1em"
	fill="none"
	stroke="currentColor"
	stroke-width="2.5"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
	focusable="false"
	data-icon={name}
	class="inline-block shrink-0 align-[-0.125em] {className}"
>
	<path d={ICON_PATHS[name]} />
</svg>
