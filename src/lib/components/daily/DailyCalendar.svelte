<script lang="ts">
	import Icon from '$lib/components/primitives/Icon.svelte';
	import type { IconName } from '$lib/shared/constants/icons';
	import { onMount, tick } from 'svelte';
	import { getI18nContext } from '$lib/i18n/context';
	import { formatDate, formatNumber, getTextDirection, type MessageKey } from '$lib/i18n';
	import { formatPercent } from '$lib/shared/presentation/format';
	import {
		accuracyTier,
		buildMonthGrid,
		shiftMonth,
		type AccuracyTier
	} from '$lib/shared/presentation/calendar';
	import type { ApiResponse } from '$lib/shared/types/api';
	import type {
		DailyCalendarDayDto,
		DailyCalendarMonthDto
	} from '$lib/shared/types/daily-calendar';

	const { locale, t } = getI18nContext();
	const rtl = getTextDirection(locale) === 'rtl';

	// Status is never carried by color alone: each kind also has its own shape.
	type Mark = AccuracyTier | 'freeze' | 'freeze_pending';
	const marks: Record<Mark, { icon: IconName; label: MessageKey; class: string }> = {
		high: { icon: 'star', label: 'calendar.high', class: 'bg-[var(--color-success)]' },
		mid: { icon: 'diamond', label: 'calendar.mid', class: 'bg-[var(--color-primary)]' },
		low: { icon: 'dot', label: 'calendar.low', class: 'bg-[var(--color-danger)]' },
		freeze: { icon: 'snowflake', label: 'calendar.freeze', class: 'bg-[var(--color-info)]' },
		freeze_pending: {
			icon: 'snowflake',
			label: 'calendar.freezePending',
			class: 'bg-white border-dashed'
		}
	};
	const legend = Object.entries(marks);

	// 2024-01-01 is a Monday.
	const weekdays = Array.from({ length: 7 }, (_, index) => {
		const date = new Date(Date.UTC(2024, 0, 1 + index));
		const name = (weekday: 'narrow' | 'short' | 'long') =>
			formatDate(locale, date, { weekday, timeZone: 'UTC' });
		return { narrow: name('narrow'), short: name('short'), long: name('long') };
	});

	let data = $state<DailyCalendarMonthDto | null>(null);
	let loading = $state(true);
	let failed = $state(false);
	/** Month being shown or fetched; null until the server says what "now" is. */
	let month = $state<string | null>(null);
	let focusedDate = $state<string | null>(null);
	let grid = $state<HTMLTableElement>();
	let latestRequest = 0;

	async function load(target: string | null) {
		const request = ++latestRequest;
		month = target;
		loading = true;
		failed = false;
		try {
			const query = target ? `?month=${target}` : '';
			const res = await fetch(`/api/challenge/daily/calendar${query}`);
			const payload = (await res.json()) as ApiResponse<DailyCalendarMonthDto>;
			// A newer navigation supersedes this response.
			if (request !== latestRequest) return;
			if (!payload.ok) {
				failed = true;
				return;
			}
			data = payload.data;
			month = payload.data.month;
		} catch {
			if (request === latestRequest) failed = true;
		} finally {
			if (request === latestRequest) loading = false;
		}
	}

	onMount(() => {
		void load(null);
	});

	let currentMonth = $derived(data?.today.slice(0, 7) ?? null);
	let canGoBack = $derived(!!data && !!month && month > data.firstMonth);
	let canGoForward = $derived(!!month && !!currentMonth && month < currentMonth);
	/** Set only while `data` matches the month on screen. */
	let shown = $derived(!loading && !failed && data && data.month === month ? data : null);
	let byDate = $derived(new Map(shown?.days.map((day) => [day.date, day])));
	let weeks = $derived(shown ? buildMonthGrid(shown.month) : []);
	let dates = $derived(weeks.flat().filter((date): date is string => date !== null));
	// One tab stop for the whole grid (roving tabindex).
	let tabDate = $derived(
		focusedDate && dates.includes(focusedDate)
			? focusedDate
			: shown && dates.includes(shown.today)
				? shown.today
				: (dates[0] ?? null)
	);
	let monthTitle = $derived(
		month
			? formatDate(locale, `${month}-01T00:00:00Z`, {
					month: 'long',
					year: 'numeric',
					timeZone: 'UTC'
				})
			: ''
	);

	function goTo(delta: -1 | 1) {
		if (!month || (delta < 0 ? !canGoBack : !canGoForward)) return;
		void load(shiftMonth(month, delta));
	}

	function percentOf(day: DailyCalendarDayDto | undefined): number | null {
		return day?.accuracy == null ? null : Math.round(day.accuracy);
	}

	function markOf(day: DailyCalendarDayDto | undefined): Mark | null {
		if (!day) return null;
		if (day.status !== 'completed') return day.status;
		return accuracyTier(percentOf(day) ?? 0);
	}

	function describe(date: string, view: DailyCalendarMonthDto): string {
		const day = byDate.get(date);
		const percent = percentOf(day);
		let status: string;
		if (percent !== null) {
			status = t('calendar.completedDay', { accuracy: formatPercent(percent, locale) });
		} else if (day) {
			status = t(marks[day.status as 'freeze' | 'freeze_pending'].label);
		} else {
			status = t(date > view.today ? 'calendar.upcoming' : 'calendar.notCompleted');
		}
		const name = formatDate(locale, `${date}T00:00:00Z`, {
			dateStyle: 'full',
			timeZone: 'UTC'
		});
		return [date === view.today ? t('calendar.today') : null, name, status]
			.filter(Boolean)
			.join('. ');
	}

	async function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'PageUp' || event.key === 'PageDown') {
			event.preventDefault();
			goTo(event.key === 'PageUp' ? -1 : 1);
			return;
		}
		const index = dates.indexOf((event.target as HTMLElement).dataset.date ?? '');
		if (index < 0) return;
		const column = weeks.flat().indexOf(dates[index]) % 7;
		const horizontal = rtl ? -1 : 1;
		const moves: Record<string, number> = {
			ArrowLeft: -horizontal,
			ArrowRight: horizontal,
			ArrowUp: -7,
			ArrowDown: 7,
			Home: -column,
			End: 6 - column
		};
		if (!(event.key in moves)) return;
		event.preventDefault();
		focusedDate = dates[Math.min(dates.length - 1, Math.max(0, index + moves[event.key]))];
		await tick();
		grid?.querySelector<HTMLElement>(`[data-date="${focusedDate}"]`)?.focus();
	}

	const navClass =
		'flex size-11 shrink-0 cursor-pointer items-center justify-center border-[3px] border-[var(--color-border)] bg-white text-lg font-black shadow-[var(--shadow-hard-sm)] aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:shadow-none';
</script>

<section
	class="border-[3px] border-[var(--color-border)] bg-white p-3 shadow-[var(--shadow-hard)] sm:p-6"
	aria-labelledby="daily-calendar-title"
	aria-busy={loading}
>
	<div class="mx-auto max-w-xl">
		<header class="mb-4">
			<h2 id="daily-calendar-title" class="text-xl font-black">{t('calendar.title')}</h2>
			<p class="text-sm font-semibold text-[var(--color-muted)]">{t('calendar.subtitle')}</p>
		</header>

		<div class="mb-3 flex items-center justify-between gap-2">
			<button
				type="button"
				class={navClass}
				aria-label={t('calendar.previousMonth')}
				aria-disabled={!canGoBack}
				onclick={() => goTo(-1)}
			>
				<span aria-hidden="true">{rtl ? '→' : '←'}</span>
			</button>
			<p class="text-center text-lg font-black capitalize" aria-live="polite">{monthTitle}</p>
			<button
				type="button"
				class={navClass}
				aria-label={t('calendar.nextMonth')}
				aria-disabled={!canGoForward}
				onclick={() => goTo(1)}
			>
				<span aria-hidden="true">{rtl ? '←' : '→'}</span>
			</button>
		</div>

		{#if loading}
			<p
				role="status"
				class="flex min-h-64 items-center justify-center text-sm font-bold text-[var(--color-muted)]"
			>
				{t('calendar.loading')}
			</p>
		{:else if failed}
			<div role="alert" class="flex min-h-64 flex-col items-center justify-center gap-3">
				<p class="text-center text-sm font-bold">{t('calendar.error')}</p>
				<button
					type="button"
					class="min-h-11 cursor-pointer border-[3px] border-[var(--color-border)] bg-[var(--color-primary)] px-4 text-sm font-black uppercase shadow-[var(--shadow-hard-sm)]"
					onclick={() => load(month)}
				>
					{t('calendar.retry')}
				</button>
			</div>
		{:else if shown}
			<table
				bind:this={grid}
				role="grid"
				class="w-full table-fixed border-separate border-spacing-1"
				aria-label={monthTitle}
			>
				<thead>
					<tr>
						{#each weekdays as weekday (weekday.long)}
							<th scope="col" abbr={weekday.long} class="pb-1 text-xs font-black">
								<span class="sm:hidden" aria-hidden="true">{weekday.narrow}</span>
								<span class="hidden sm:inline" aria-hidden="true">{weekday.short}</span>
								<span class="sr-only">{weekday.long}</span>
							</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each weeks as week, weekIndex (weekIndex)}
						<tr>
							{#each week as date, column (column)}
								{#if date}
									{@const day = byDate.get(date)}
									{@const mark = markOf(day)}
									{@const percent = percentOf(day)}
									<td
										class={`h-14 border-2 p-0 text-center align-middle focus-visible:outline-4 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-blue)] ${mark ? `border-[var(--color-border)] ${marks[mark].class}` : date > shown.today ? 'border-transparent text-[var(--color-muted)] opacity-50' : 'border-[#d7d0c4]'} ${date === shown.today ? 'shadow-[inset_0_0_0_3px_var(--color-ink)]' : ''}`}
										tabindex={date === tabDate ? 0 : -1}
										aria-current={date === shown.today ? 'date' : undefined}
										data-date={date}
										data-mark={mark}
										title={describe(date, shown)}
										onkeydown={handleKeydown}
										onfocus={() => (focusedDate = date)}
									>
										<span class="sr-only">{describe(date, shown)}</span>
										<span aria-hidden="true" class="flex flex-col items-center leading-tight">
											<span class="text-sm font-black">
												{formatNumber(locale, Number(date.slice(8)))}
											</span>
											{#if mark}
												<Icon name={marks[mark].icon} class="text-sm" />
											{/if}
											{#if percent !== null}
												<span class="text-[0.625rem] font-bold sm:text-xs">
													{formatPercent(percent, locale)}
												</span>
											{/if}
										</span>
									</td>
								{:else}
									<td></td>
								{/if}
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>

			{#if !shown.hasHistory}
				<p class="mt-3 text-center text-sm font-bold">{t('calendar.emptyHistory')}</p>
			{:else if shown.days.length === 0}
				<p class="mt-3 text-center text-sm font-bold">{t('calendar.emptyMonth')}</p>
			{/if}
		{/if}

		<ul class="mt-4 flex flex-wrap gap-x-4 gap-y-2" aria-label={t('calendar.legend')}>
			{#each legend as [key, mark] (key)}
				<li class="flex items-center gap-1.5 text-xs font-bold">
					<span
						aria-hidden="true"
						class={`flex size-6 items-center justify-center border-2 border-[var(--color-border)] ${mark.class}`}
					>
						<Icon name={mark.icon} />
					</span>
					{t(mark.label)}
				</li>
			{/each}
		</ul>
	</div>
</section>
