import { stops, validMode, validOffer } from './Stops.js';
import { TourPanel } from './TourPanel.js';
import { playback, tickAt, HZ } from '../SurgeTime.js';

// The guide owns the route. Consent and auto-travel are always local. A
// snapshot describes a demo, never an instruction to teleport a stranger.
export class Tour {
	constructor( session, Panel = TourPanel ) {
		this.session = session;
		this.active = this.following = false;
		this.walking = this.grid = false;
		this.visited = new Set();
		this.travel = true;
		this.id = this.revision = this.generation = 0;
		this.mark = this.demo = this.offer = this.tide = null;
		this.panel = new Panel( this );
	}

	send( fields ) {
		if ( this.session.connected ) this.session.link.send( { type: 'tour', id: this.id, ...fields } );
	}

	sync() {
		if ( ! this.session.guest && this.active ) {
			this.send( { event: 'show', stop: this.stop, mode: this.mode, mark: this.mark, revision: this.revision,
				modeAt: this.modeAt, tide: this.tide, grid: this.grid, walking: this.walking, visited: [ ...this.visited ] } );
		}
	}

	receive( msg ) {
		if ( ! this.session.connected ) return;
		if ( ! this.session.guest ) {
			if ( msg.event === 'ask' && ! this.active ) {
				this.session.app.ui.ui.toast( 'Your friend would like a developer tour. Choose Guide tour in the island panel.' );
				return;
			}
			if ( ! this.active || this.id !== msg.id ) return;
			if ( msg.event === 'join' || msg.event === 'leave' ) {
				this.following = msg.event === 'join';
				this.panel.refresh();
				if ( this.following ) this.sync();
			}
			if ( this.following && msg.event === 'try' && msg.stop === this.stop ) this.tryMode( msg.mode );
			if ( this.following && msg.event === 'grid' && typeof msg.value === 'boolean' ) this.setGrid( msg.value );
			if ( this.following && this.walking && msg.event === 'discover' ) this.discover( msg.stop );
			return;
		}
		if ( msg.event === 'end' && msg.id === this.offer?.id ) return this.close();
		if ( msg.event !== 'show' || ! validOffer( msg ) || ! Number.isSafeInteger( msg.revision ) ||
			! Number.isSafeInteger( msg.modeAt ) || msg.modeAt < 1 || msg.modeAt > msg.revision ||
			msg.id < this.id || ( this.offer && msg.id === this.offer.id && msg.revision <= this.offer.revision ) ) return;
		const fresh = msg.id !== this.offer?.id;
		if ( fresh && this.active ) this.close();
		this.offer = msg;
		this.id = msg.id;
		if ( this.active ) this.accept( msg );
		else if ( fresh ) this.panel.prompt();
	}

	open( walk = false ) {
		if ( walk && ! this.session.guest && this.active ) return this.go( 'trail' );
		if ( this.active ) return this.panel.fold( false );
		if ( this.session.guest ) {
			if ( this.offer ) return this.panel.prompt();
			this.send( { event: 'ask' } );
			this.session.app.ui.ui.toast( 'Asked your friend to guide a tour' );
			return;
		}
		this.id ++;
		this.revision = 0;
		this.active = true;
		this.session.voice.unlock();
		this.go( walk ? 'trail' : 'cargo' );
	}

	join() {
		if ( ! this.session.guest || ! this.offer || this.active ) return;
		this.session.voice.unlock();
		this.active = true;
		this.send( { event: 'join' } );
		this.accept( this.offer );
	}

	accept( msg ) {
		this.mark = msg.mark;
		this.walking = !! msg.walking;
		this.visited = new Set( msg.visited );
		this.grid = msg.stop === 'tsunami' && !! msg.grid;
		this.tide = msg.stop === 'tsunami' ? msg.tide : null;
		if ( msg.stop !== this.stop ) this.enter( msg.stop, msg.mode );
		else if ( msg.mode !== this.mode || msg.modeAt !== this.modeAt ) this.setMode( msg.mode );
		this.modeAt = msg.modeAt;
		this.revision = msg.revision;
		if ( this.stop === 'tsunami' ) this.session.app.extremeSea?.setGrid( this.grid );
		this.panel.refresh();
	}

	go( stop ) {
		if ( ! this.active || this.session.guest || ( stop !== 'trail' && ! Object.hasOwn( stops, stop ) ) ) return;
		if ( stop === 'trail' ) this.walking = true;
		else this.visited.add( stop );
		this.mark = this.tide = null;
		this.grid = false;
		this.modeAt = ++this.revision;
		this.enter( stop, stop === 'trail' ? 'explore' : stops[ stop ].start );
		this.sync();
	}

	// Walking partners may open each other's finds. This never moves either
	// camera. Each keeper can opt into the staged view from their field notes.
	discover( stop ) {
		if ( ! this.active || ! this.walking || this.stop === stop || typeof stop !== 'string' ||
			( stop !== 'trail' && ! Object.hasOwn( stops, stop ) ) ) return;
		if ( this.session.guest ) return this.send( { event: 'discover', stop } );
		this.go( stop );
	}

	setGrid( value ) {
		if ( this.stop !== 'tsunami' || typeof value !== 'boolean' || value === this.grid ) return;
		if ( this.session.guest ) return this.send( { event: 'grid', value } );
		this.grid = value;
		this.revision ++;
		this.session.app.extremeSea?.setGrid( value );
		this.panel.refresh();
		this.sync();
	}

	async enter( stop, mode ) {
		const generation = ++this.generation;
		if ( this.stop !== stop ) this.returnFromFlight();
		this.closeView = false;
		this.cellView = null;
		this.demo?.dispose();
		this.demo = null;
		this.failed = false;
		this.stop = stop;
		this.mode = mode;
		this.panel.render();
		if ( stop === 'trail' ) return;
		if ( this.travel && ! this.walking ) this.visit();
		try {
			const Demo = await stops[ stop ].load();
			if ( generation !== this.generation ) return;
			this.demo = new Demo( this.session, stops[ stop ] );
			this.demo.set( this.mode );
		} catch ( error ) {
			if ( generation !== this.generation ) return;
			this.demo?.dispose();
			this.demo = null;
			this.failed = true;
			console.warn( 'Could not start tour stop ' + stop, error );
		}
		this.panel.refresh();
	}

	visit( close = false ) {
		if ( ! this.active || this.stop === 'trail' ) return;
		const s = stops[ this.stop ];
		this.closeView = !! close && !! s.closeView;
		this.cellView = close === 'cells' ? this.demo?.cellView?.() : null;
		const [ cx, startZ, tx, ty, tz, separation, altitude ] = this.cellView || ( this.closeView ? s.closeView : s.view );
		const { back = 0, turn = 0 } = this.panel.framing?.() || {};
		const side = this.session.guest ? separation : -separation;
		const angle = altitude ? Math.atan2( cx - tx, startZ - tz ) : 0;
		const z = startZ + back - side * Math.sin( angle );
		const x = cx + side * Math.cos( angle );
		const { app } = this.session;
		const yaw = this.cellView ? 0 : Math.atan2( x - tx, z - tz ) - turn;
		const range = Math.hypot( tx - x, tz - z );
		if ( altitude ) {
			if ( ! this.session.surge.available ) return;
			const { player, fly, camera, freeCam } = app;
			const from = freeCam ? fly : player;
			this.beforeFlight ??= { freeCam, position: ( freeCam ? camera : player ).position.clone(), yaw: from.yaw, pitch: from.pitch };
			app.setFreeCam( true );
			fly.velocity.set( 0, 0, 0 );
			fly.setPose( { x, y: altitude, z }, yaw, this.cellView ? -1.55 : Math.atan2( ty - altitude, range ) );
			app.cameraCut();
			return;
		}
		const y = app.terrainData.heightAt( x, z ) + .05;
		this.session.moveTo( x, y, z, yaw, Math.atan2( ty - y - 1.62, range ) );
	}

	returnFromFlight() {
		if ( ! this.beforeFlight ) return;
		const { position: p, yaw, pitch, freeCam } = this.beforeFlight;
		this.beforeFlight = null;
		const { app } = this.session;
		if ( ! app.freeCam ) return; // The player already chose to land.
		if ( ! freeCam ) return this.session.moveTo( p.x, p.y, p.z, yaw, pitch );
		app.fly.velocity.set( 0, 0, 0 );
		app.fly.setPose( p, yaw, pitch );
		app.cameraCut();
	}

	get seaTime() {
		return this.tide ? tickAt( this.tide, this.session.watch.hostTime ) / HZ : null;
	}

	tryMode( mode ) {
		if ( ! this.active || ! validMode( this.stop, mode ) ) return;
		if ( this.session.guest ) return this.send( { event: 'try', stop: this.stop, mode } );
		if ( this.stop === 'tsunami' ) {
			if ( ! this.session.surge.available ) return;
			const next = playback( this.tide, mode, this.session.watch.hostTime );
			if ( next === this.tide ) return;
			this.tide = next;
		}
		this.modeAt = ++this.revision;
		this.setMode( mode );
		this.sync();
	}

	setMode( mode ) {
		if ( this.failed || ( this.stop === 'cargo' && mode === 'near' ) ) return this.enter( this.stop, mode );
		this.mode = mode;
		this.demo?.set( mode );
		this.panel.refresh();
	}

	pin() {
		if ( this.session.guest || ! this.active ) return;
		const { x, y, z } = this.session.app.camera.position;
		this.mark = this.mark ? null : [ x, y - .6, z ];
		this.revision ++;
		this.panel.refresh();
		this.sync();
	}

	exit() {
		if ( ! this.active ) return;
		const guest = this.session.guest;
		this.send( { event: guest ? 'leave' : 'end' } );
		this.close( guest );
	}

	close( keepOffer = false ) {
		this.generation ++;
		this.returnFromFlight();
		this.demo?.dispose();
		this.demo = this.mark = this.stop = this.mode = this.tide = null;
		this.active = this.following = this.walking = this.grid = false;
		this.visited.clear();
		if ( ! keepOffer ) this.offer = null;
		this.panel.hide();
	}

	disconnected() {
		this.close();
		this.id = 0;
		this.travel = true;
	}

	update( dt ) {
		if ( ! this.active ) return;
		this.demo?.update( dt );
		this.panel.update( dt );
	}
}
