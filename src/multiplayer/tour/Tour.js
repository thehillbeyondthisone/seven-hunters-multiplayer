import { stops, validMode, validOffer } from './Stops.js';
import { TourPanel } from './TourPanel.js';

// The guide owns the route. Consent and auto-travel are always local. A
// snapshot describes a demo, never an instruction to teleport a stranger.
export class Tour {
	constructor( session, Panel = TourPanel ) {
		this.session = session;
		this.active = this.following = false;
		this.travel = true;
		this.id = this.revision = this.generation = 0;
		this.mark = this.demo = this.offer = null;
		this.panel = new Panel( this );
	}

	send( fields ) {
		if ( this.session.connected ) this.session.link.send( { type: 'tour', id: this.id, ...fields } );
	}

	sync() {
		if ( ! this.session.guest && this.active ) {
			this.send( { event: 'show', stop: this.stop, mode: this.mode, mark: this.mark, revision: this.revision, modeAt: this.modeAt } );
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

	open() {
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
		this.go( 'cargo' );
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
		if ( msg.stop !== this.stop ) this.enter( msg.stop, msg.mode );
		else if ( msg.mode !== this.mode || msg.modeAt !== this.modeAt ) this.setMode( msg.mode );
		this.modeAt = msg.modeAt;
		this.revision = msg.revision;
		this.panel.refresh();
	}

	go( stop ) {
		if ( ! this.active || this.session.guest || ! Object.hasOwn( stops, stop ) ) return;
		this.mark = null;
		this.modeAt = ++this.revision;
		this.enter( stop, stops[ stop ].start );
		this.sync();
	}

	async enter( stop, mode ) {
		const generation = ++this.generation;
		this.demo?.dispose();
		this.demo = null;
		this.failed = false;
		this.stop = stop;
		this.mode = mode;
		this.panel.render();
		if ( this.travel ) this.visit();
		try {
			const Demo = await stops[ stop ].load();
			if ( generation !== this.generation ) return;
			this.demo = new Demo( this.session );
			this.demo.set( this.mode );
		} catch ( error ) {
			if ( generation !== this.generation ) return;
			this.demo?.dispose();
			this.demo = null;
			this.failed = true;
			console.warn( 'Tour exhibit unavailable', error );
		}
		this.panel.refresh();
	}

	visit() {
		if ( ! this.active ) return;
		const [ cx, startZ, tx, ty, tz, separation ] = stops[ this.stop ].view;
		const { back = 0, turn = 0 } = this.panel.framing?.() || {};
		const z = startZ + back;
		const x = cx + ( this.session.guest ? separation : -separation );
		const y = this.session.app.terrainData.heightAt( x, z ) + .05;
		const yaw = Math.atan2( x - tx, z - tz ) - turn;
		this.session.moveTo( x, y, z, yaw, Math.atan2( ty - y - 1.62, Math.hypot( tx - x, tz - z ) ) );
	}

	tryMode( mode ) {
		if ( ! this.active || ! validMode( this.stop, mode ) ) return;
		if ( this.session.guest ) return this.send( { event: 'try', stop: this.stop, mode } );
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
		this.demo?.dispose();
		this.demo = this.mark = this.stop = this.mode = null;
		this.active = this.following = false;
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
		this.panel.update();
	}
}
