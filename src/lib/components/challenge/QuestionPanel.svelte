<script lang="ts">
	import type { QuestionType } from '$lib/shared/constants/challenge';
	import QuestionPrompt from '$lib/components/challenge/QuestionPrompt.svelte';
	import { getI18nContext } from '$lib/i18n/context';

	type ActiveQuestion = {
		questionType: QuestionType;
		prompt: string;
		orderIndex: number;
	};

	type Props = {
		question: ActiveQuestion;
	};

	let { question }: Props = $props();
	const { t } = getI18nContext();
</script>

<section
	class="question-enter border-[3px] border-[var(--color-border)] bg-white p-5 shadow-[var(--shadow-hard)] sm:p-6"
>
	<div class="mb-4 flex items-center justify-end">
		<span class="text-sm font-black text-[var(--color-muted)]"
			>{t('arena.questionNumber', { number: question.orderIndex + 1 })}</span
		>
	</div>

	<QuestionPrompt
		prompt={question.prompt}
		questionType={question.questionType}
		headingClass="text-2xl leading-tight font-black sm:text-3xl"
	/>
</section>
