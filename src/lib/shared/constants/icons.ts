/**
 * Drawn icons on a 24x24 grid, stroked with the current colour. Plain data, so the browser
 * (Icon.svelte) and the share card renderer draw exactly the same shapes.
 */
export const ICON_PATHS = {
	check: 'M4 12.5 9.5 18 20 6',
	cross: 'M5 5 19 19M19 5 5 19',
	star: 'M12 3 14.7 8.9 21 9.6 16.3 13.9 17.6 20.2 12 17 6.4 20.2 7.7 13.9 3 9.6 9.3 8.9Z',
	diamond: 'M12 3 21 12 12 21 3 12Z',
	dot: 'M12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10ZM12 10a2 2 0 1 0 0 4 2 2 0 1 0 0-4Z',
	snowflake: 'M12 2v20M3.3 7 20.7 17M20.7 7 3.3 17M9 4l3 2 3-2M9 20l3-2 3 2',
	stopwatch: 'M12 7a7.5 7.5 0 1 0 0 15 7.5 7.5 0 1 0 0-15ZM12 10.5v4l3 1.5M9 2h6M12 2v5',
	clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18ZM12 7v5l4 2',
	bolt: 'M13 2 5 14h6l-1 8 9-12h-6Z',
	flame:
		'M12 22c-4 0-7-2.700-7-6.500 0-4 3.500-6 5-11.500 3 2 4 5 3.500 8 1.500-.500 2.500-2 2.500-3.500 2 2 3 4.500 3 7 0 3.800-3 6.500-7 6.500Z',
	alert: 'M12 3 22 21H2ZM12 10v5M12 18v.100',
	bang: 'M8 4v11M16 4v11M8 19.900v.100M16 19.900v.100',
	info: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18ZM12 11v6M12 7.500v.100',
	lock: 'M5 11h14v10H5ZM8 11V7a4 4 0 0 1 8 0v4',
	trophy: 'M7 3h10v7a5 5 0 0 1-10 0ZM7 5H3v2a4 4 0 0 0 4 4M17 5h4v2a4 4 0 0 1-4 4M12 15v6M8 21h8',
	swords: 'M4 4 16 16M20 4 8 16M13 19l6-6M5 13l6 6M17 17l3 3M7 17l-3 3',
	tie: 'M5 9h14M5 15h14',
	target: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18ZM12 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8Z',
	chat: 'M3 4h18v13H10l-5 4v-4H3Z',
	image: 'M3 4h18v16H3ZM3 17l5-5 4 4 3-3 6 6M15.500 8.500v.100'
} as const;

export type IconName = keyof typeof ICON_PATHS;
