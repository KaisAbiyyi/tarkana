<script lang="ts">
	let { active, class: className = 'h-5 w-5' }: { active: boolean; class?: string } = $props();
</script>

<svg
	class={className}
	viewBox="0 0 24 24"
	fill={active ? 'var(--color-primary-strong)' : 'none'}
	stroke="currentColor"
	stroke-width="2"
	stroke-linejoin="round"
	aria-hidden="true"
	focusable="false"
>
	<path
		d="M12 2c1 4 7 6.5 7 12.5a7 7 0 1 1-14 0c0-2.5 1.2-4.5 2.5-5.5 0 2 1 3 2 3 0-4 .5-7 2.5-10z"
	/>
</svg>
