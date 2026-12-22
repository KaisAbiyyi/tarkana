/** `HH:MM:SS`, clamped at zero. */
export function formatCountdown(totalSeconds: number): string {
	const clamped = Math.max(0, Math.floor(totalSeconds));
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${pad(Math.floor(clamped / 3600))}:${pad(Math.floor((clamped % 3600) / 60))}:${pad(clamped % 60)}`;
}
