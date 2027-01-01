// Surge uses fixed 1/30 s ticks on both machines. A tour can run that clock
// at a different rate without changing the rest of the shared island.
export const HZ = 30, SECOND = 18 * HZ, SURGE_DURATION = 70;
export const END = SURGE_DURATION * HZ;

// The anchor is stamped in host time. A rate change preserves the fraction
// of a tick already played. A pause selects an exact, reproducible field.
export function tickAt( anchor, now ) {
	if ( ! anchor ) return 0;
	return Math.min( END, anchor.tick + Math.max( 0, now - anchor.at ) * HZ * anchor.rate );
}

export function playback( anchor, mode, at ) {
	const tick = tickAt( anchor, at );
	if ( mode === 'reset' ) return null;
	if ( mode === 'crest' ) return { at, tick: SECOND, rate: 0 };
	if ( mode === 'play' || mode === 'slow' ) {
		return { at, tick: tick >= END ? 0 : tick, rate: mode === 'play' ? 1 : .25 };
	}
	if ( ! anchor || tick >= END ) return anchor;
	if ( mode === 'pause' && anchor.rate ) return { at, tick: Math.floor( tick + 1e-7 ), rate: 0 };
	if ( mode === 'step' && ! anchor.rate ) return { at, tick: tick + 1, rate: 0 };
	return anchor;
}

export function validPlayback( anchor, mode ) {
	if ( mode === 'reset' ) return anchor === null;
	if ( ! anchor || ! Number.isFinite( anchor.at ) || anchor.at < 0 ||
		! Number.isFinite( anchor.tick ) || anchor.tick < 0 || anchor.tick > END ) return false;
	if ( mode === 'play' || mode === 'slow' ) return anchor.rate === ( mode === 'play' ? 1 : .25 );
	return anchor.rate === 0 && Number.isInteger( anchor.tick ) && ( mode !== 'crest' || anchor.tick === SECOND );
}
