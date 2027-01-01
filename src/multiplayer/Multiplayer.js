import { Interact } from '../story/Interact.js';
import { TOWER, updateDoor } from '../world/flannan/Station.js';
import { Partner } from './Partner.js';
import { Voice } from './Voice.js';
import { Surge } from './Surge.js';
import { invitation, newKey } from './Signal.js';
import { Link } from './Link.js';
import { Watch, validPose, follow } from './Watch.js';
import { CrewPanel } from './CrewPanel.js';
import { Tour } from './tour/Tour.js';
import { KeeperKit } from './kit/KeeperKit.js';

export class Multiplayer {
	constructor( app ) {
		this.app = app;
		this.voice = new Voice( app );
		this.partner = new Partner( app );
		this.surge = new Surge( app );
		this.key = invitation( location.hash );
		this.doors = app.village.station.moving.doors;
		this.interact = new Interact( app );
		for ( const d of this.doors ) this.interact.add( {
			id: d.name, at: d.center, reach: 2.4, size: Math.max( .45, d.width / 2 ),
			text: () => ( d.target ? 'Shut' : 'Open' ) + ( /gate/i.test( d.name ) ? ' gate' : ' door' ),
			use: () => this.action( 'door', d.name ),
		} );
		this.watch = new Watch( new Map( this.doors.map( d => [ d.name, !! d.target ] ) ), () => this.apply() );
		this.apply();
		this.seq = this.nextMove = this.nextSync = 0;
		this.remote = this.target = null;
		this.place( 'west', !! this.key );
		this.kit = new KeeperKit( this );
		this.panel = new CrewPanel( this );
		this.tour = new Tour( this );
		if ( app.audio ) {
			const existing = app.audio.onKeeperStep;
			app.audio.onKeeperStep = surface => {
				existing?.( surface );
				if ( this.connected ) this.link.send( { type: 'step', surface } );
			};
		}
		window.addEventListener( 'pagehide', () => this.link?.close() );
	}

	get connected() { return !! this.link?.connected; }
	get guest() { return this.link && ! this.link.host; }
	get weather() { return this.watch.weather; }

	start() {
		this.started = true;
		this.voice.unlock();
		this.panel.root.hidden = false;
		if ( this.key ) {
			history.replaceState( history.state, '', location.pathname + location.search );
			this.link = new Link( this, false );
			this.status( 'Finding the host…' );
			this.link.start( this.key );
		}
		this.panel.refresh();
	}

	invite() {
		if ( this.link ) return;
		const key = newKey(), url = new URL( location.href );
		url.hash = 'crew=' + key;
		this.link = new Link( this, true );
		this.status( 'Opening an invitation…' );
		this.panel.share( url.href );
		this.link.start( key );
	}

	status( text ) { this.panel.message.textContent = text; }

	joined() {
		this.status( 'Two keepers ashore' );
		this.key = null;
		this.nextSync = 0;
		if ( ! this.guest ) this.link.send( this.watch.snapshot() );
		this.kit.sync();
		this.tour.sync();
		this.tour.panel.refresh();
		this.panel.refresh();
	}

	left( reason ) {
		this.tour.disconnected();
		this.kit.disconnected();
		this.watch.local();
		this.remote = this.target = this.link = this.key = null;
		this.status( reason );
		this.panel.refresh();
		this.panel.collapse( false );
	}

	place( name, guest = !! this.guest ) {
		const [ x, z, yaw, pitch ] = {
			west: guest ? [ -307.5, 89.6, 1.85, -.13 ] : [ -304, 87, 1.85, -.13 ],
			yard: [ guest ? -8 : -10, 15, -.58, .3 ],
			room: [ guest ? -7 : -5, 2, .2, -.12 ],
		}[ name ];
		this.moveTo( x, name === 'room' ? TOWER.floor : this.app.terrainData.heightAt( x, z ) + .05, z, yaw, pitch );
	}

	moveTo( x, y, z, yaw, pitch ) {
		const a = this.app, p = a.player;
		this.kit?.lock.close();
		a.setFreeCam( false );
		p.mode = 'walk';
		p.busy = p.grounded = false;
		p.velocity.set( 0, 0, 0 );
		p.waterMean = p._camY = null;
		p.position.set( x, y, z );
		p.yaw = yaw;
		p.pitch = pitch;
		p.update( 0 );
		a.cameraCut();
	}

	apply() {
		const { app, watch } = this;
		if ( ! app.seaWeather.active || app.seaWeather.model.preset !== watch.weather ) app.seaWeather.select( watch.weather );
		app.settings.timeSpeed = 0;
		app.settings.timeOfDay = watch.light;
		for ( const d of this.doors ) {
			const open = watch.doors.get( d.name );
			if ( !! d.target !== open ) app.stationSound?.door( d.name, open, d.center );
			d.target = Number( open );
		}
		this.panel?.refresh();
	}

	action( key, value ) {
		if ( this.guest ) {
			if ( this.connected ) this.link.send( { type: 'request', key, value } );
			return;
		}
		if ( key === 'wave' && ! this.surge.available ) return;
		if ( this.watch.change( key, value ) && this.connected ) this.link.send( this.watch.snapshot() );
	}

	receive( msg, movement ) {
		if ( movement ) {
			if ( validPose( msg ) && ( ! this.target || msg.seq > this.target.seq ) ) this.target = msg;
			return;
		}
		if ( msg.type === 'tour' ) return this.tour.receive( msg );
		if ( msg.type === 'kit' ) return this.kit.receive( msg );
		const w = this.watch;
		if ( msg.type === 'step' && this.remote && [ 'sand', 'wetsand', 'rock', 'grass', 'wood', 'water' ].includes( msg.surface ) ) {
			const { x, feetY, z } = this.remote;
			if ( this.app.camera.position.distanceTo( this.remote ) < 23 )
				this.app.audio?._shotAt( 'step_' + msg.surface, 'step', x, feetY + .1, z, -45, .96 + Math.random() * .08, 0, 2 );
		} else if ( this.guest ) {
			if ( msg.type === 'island' ) w.accept( msg );
			if ( msg.type === 'pong' ) w.sync( msg.sent, msg.now );
		} else if ( msg.type === 'request' ) this.action( msg.key, msg.value );
		else if ( msg.type === 'ping' && Number.isFinite( msg.sent ) ) this.link.send( { type: 'pong', sent: msg.sent, now: w.now() } );
	}

	advanceSea( dt ) {
		const elapsed = this.watch.elapsed;
		if ( ! this.guest && elapsed >= this.surge.duration ) this.action( 'wave', false );
		// Only participants switch to the tour clock. A regular sandbox surge
		// can run its course for a keeper who declined the tour.
		const touring = this.tour.stop === 'tsunami';
		this.surge.update( dt, touring ? this.tour.seaTime : elapsed, touring, this.tour.tide?.rate === 0 );
	}

	update( dt ) {
		const { app, watch, link } = this;
		this.interact.enabled = this.started && ! app.freeCam && ! this.kit.lock.active;
		this.interact.update( dt );
		for ( const door of this.doors ) updateDoor( door, dt );
		const now = watch.now();
		this.remote = follow( this.remote, this.target, dt );
		this.kit.update( dt, now );
		if ( this.connected && now >= this.nextMove ) {
			const { x, y, z } = app.camera.position, { yaw, pitch } = app.freeCam ? app.fly : app.player;
			const pose = { x, y, z, yaw, pitch, feetY: app.freeCam ? y - 1.62 : app.player.position.y,
				mode: app.freeCam ? 'fly' : app.player.mode, seq: ++this.seq, mic: this.voice.micOn };
			// A display reading only. The other keeper never drives physics with it.
			if ( this.tour.tide && this.surge.active && this.surge.tour ) {
				pose.water = [ this.tour.id, this.tour.modeAt, this.surge.tick ];
			}
			this.kit.writePose( pose );
			link.send( pose, true );
			this.nextMove = now + .045;
		}
		if ( this.connected && now >= this.nextSync ) {
			link.send( this.guest ? { type: 'ping', sent: now } : watch.snapshot() );
			this.kit.sync();
			this.tour.sync();
			this.nextSync = now + 3;
		}
		const acrossViews = this.tour.stop === 'tsunami' && ( this.guest || this.tour.following );
		this.voice.update( dt, this.remote, acrossViews );
		this.partner.update( dt, this.remote, this.voice.speaking, this.kit.holding );
		this.kit.laser.update( dt, this.kit.localPoint, this.kit.remotePoint );
		if ( this.started ) this.panel.update();
	}
}
