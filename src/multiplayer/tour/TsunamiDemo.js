import { HZ, END } from '../SurgeTime.js';
import { stops } from './Stops.js';
import { SurgeProfile } from './SurgeProfile.js';

// Movement packets carry the last completed tick, independently of the
// reliable playback controls. Never display one from a previous command.
export function peerTick( session ) {
	const { tour, target } = session;
	const sample = target?.water;
	if ( ! Array.isArray( sample ) || sample[ 0 ] !== tour.id || sample[ 1 ] !== tour.modeAt ) return null;
	const tick = sample[ 2 ];
	return Number.isInteger( tick ) && tick >= 0 && tick < END ? tick : null;
}

export class TsunamiDemo {
	constructor( session ) {
		this.session = session;
	}

	// The host applies every command once, even if this module is still
	// loading. The panel always reflects the clock supplied by the guide.
	set( mode ) { this.mode = mode; }

	get finished() { return this.session.tour.seaTime >= this.session.surge.duration; }

	lesson() {
		const { surge, tour } = this.session;
		if ( ! surge.available ) return 'Open the island on a desktop with WebGPU to try this water simulation.';
		if ( this.finished ) return 'In the last ten seconds the simulation eased the remaining pools back to sea level. Play again to watch the coast drain.';
		if ( this.mode === 'pause' && ! ( this.session.guest || tour.following ) ) {
			return 'The flood is frozen. Move around it and look for surface ripples. Those smaller waves use a separate clock.';
		}
		if ( this.mode === 'play' && surge.tour && surge.active ) {
			const seconds = surge.tick / HZ;
			if ( seconds >= 51 ) return 'As the water retreats, the arrows can point out to sea. In the last ten seconds the game gradually drains the remaining pools.';
			if ( seconds >= 37 ) return 'A third pulse arrives from a different angle. The arrows show the current along this slice. Can you find water flowing against the incoming wave?';
			if ( seconds >= 18 ) return 'Compare the 160 m offshore pulse with the height at West Landing. The shape of the coast and the earlier flood change how far this wave climbs.';
			if ( seconds >= 7 ) return 'Watch the gold marker at West Landing. A dry cell becomes wet when its neighbours send water over the rock. The reading shows height above still water.';
		}
		return stops.tsunami.modes[ this.mode ][ 1 ];
	}

	info() {
		const { tour, surge, guest } = this.session;
		if ( ! surge.available ) return 'Tsunamis require desktop water.';
		if ( ! tour.tide ) return '30 ticks/s · 25,600 cells · 70 s';
		if ( this.finished ) return '70 s complete · Play to repeat';
		const tick = surge.tour && surge.active ? surge.tick : 0;
		const rate = tour.tide.rate;
		const state = Math.floor( tour.seaTime * HZ ) - tick > 3 ? 'Catching up' :
			rate === 0 ? 'Paused' : rate === .25 ? '¼ speed' : 'Full speed';
		const other = guest || tour.following ? ' · Friend ' + ( peerTick( this.session ) ?? '…' ) : '';
		return state + ' · ' + ( tick / HZ ).toFixed( 2 ) + ' / 70 s\nTicks · You ' + tick + other;
	}

	display( panel ) {
		const { surge, tour } = this.session;
		const playing = tour.tide && ! this.finished;
		const frozen = playing && tour.tide.rate === 0;
		const buttons = panel.modeButtons;
		for ( const [ key, button ] of buttons ) {
			button.disabled = ! surge.available ||
				( key === 'pause' && ( ! playing || frozen ) ) ||
				( key === 'step' && ! frozen ) || ( key === 'reset' && ! tour.tide );
			const selected = key === this.mode && playing;
			if ( button.ariaPressed !== String( !! selected ) ) button.ariaPressed = String( !! selected );
		}
		const hint = this.lesson();
		if ( panel.hint.textContent !== hint ) panel.hint.textContent = hint;
		const label = tour.closeView ? 'Wide view' : 'Closer view';
		if ( panel.c.angle.textContent !== label ) panel.c.angle.textContent = label;
		if ( ! surge.available || panel.folded ) return;
		this.profile ??= new SurgeProfile( this.session, panel.root.querySelector( '.tour-profile' ) );
		this.profile.draw();
	}

	update() {}
	dispose() {}
}
