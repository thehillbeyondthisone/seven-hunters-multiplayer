import { Vector3 } from '../../engine/index.js';
import { G } from '../../core/Globals.js';
import { DevArmory } from '../../dev/DevArmory.js';
import { HAULING_SHED } from '../../world/flannan/NextRooms.js';
import { ChestModel } from './ChestModel.js';
import { ChestLock } from './ChestLock.js';
import { Laser } from './Laser.js';
import { Signals } from './Signals.js';
import { PartnerArmory } from './PartnerArmory.js';

export const validPoint = p => Array.isArray( p ) && p.length === 3 && p.every( n => Number.isFinite( n ) && Math.abs( n ) < 10000 );
const clue = 'Follow the rails uphill from West landing. Look against the trackside wall of the hauling shed.';

export class KeeperKit {
	constructor( session ) {
		this.session = session;
		const { app, interact } = session;
		const x = HAULING_SHED.x, z = HAULING_SHED.z - 2.88, y = app.terrainData.heightAt( x, z );
		this.site = { x, y, z, yaw: Math.PI };
		this.at = new Vector3( x, y + .52, z );
		this.chest = new ChestModel( session, this.site );
		app.colliders.addBox( new Vector3( x, y + .41, z ), new Vector3( .78, .42, .4 ), 0, { tag: 'keeper-chest' } );
		this.unlocked = this.claimed = this.pending = this.pointing = false;
		this.lock = new ChestLock( session, () => this.solve() );
		interact.add( {
			id: 'keeper-chest', at: this.at, reach: 2.6, size: .8,
			when: () => ! this.claimed && ! this.lock.active && app.camera.position.z < z + .5,
			text: () => this.unlocked ? 'Take the Keeper’s Minigun' : 'Pick the railway chest lock',
			use: () => this.interact(),
		} );
		this.signals = [ new Signals( app, false ), new Signals( app, true ) ];
		this.laser = new Laser( session );
		this.localPoint = this.remotePoint = this.lastPose = null;
		this.endpoint = new Vector3();
		this.partnerGun = new PartnerArmory( app );
	}

	get own() { return this.signals[ this.session.guest ? 1 : 0 ]; }
	get other() { return this.signals[ this.session.guest ? 0 : 1 ]; }

	toast( message ) { this.session.app.ui.ui.toast( message, 4500 ); }

	equip() { return DevArmory.create( this.session.app ); }

	use( item ) {
		const { app, watch, started } = this.session;
		if ( ! started || ! app.input.enabled || this.lock.active || app.ui.ui.photoMode ) return;
		if ( item === 'chest' ) {
			if ( this.claimed ) app.toggleDevArmory();
			else this.toast( clue );
			return;
		}
		if ( item === 'laser' ) {
			this.pointing = ! this.pointing;
			if ( this.pointing && app.devArmory?.equipped ) app.devArmory.toggle();
			return;
		}
		const eye = app.camera.position, { yaw } = app.freeCam ? app.fly : app.player;
		if ( item === 'flag' ) {
			const flag = this.own.flag;
			if ( ! flag.visible ) {
				const x = eye.x - Math.sin( yaw ) * 2.5, z = eye.z - Math.cos( yaw ) * 2.5;
				const y = Math.max( app.terrainData.heightAt( x, z ), app.colliders.groundHeightAt( x, z, eye.y ) );
				if ( y < G.seaLevel.value || Math.abs( eye.y - 1.62 - y ) > 2.2 ) {
					this.toast( 'Stand on land with a clear patch a few steps ahead to plant your flag.' );
					return;
				}
				flag.position.set( x, y, z );
			}
			flag.visible = ! flag.visible;
		} else if ( item === 'flare' ) {
			// Each player owns one signal. Capture the wind at launch so both
			// browsers replay the same arc even if the weather changes.
			const wind = G.windDir.value, speed = Math.min( 2, G.windSpeed.value * .12 );
			this.own.flight = { origin: eye.toArray(), yaw, start: watch.hostTime, dx: wind.x * speed, dz: wind.y * speed };
		}
		this.sync();
	}

	interact() {
		const { app, connected, guest } = this.session;
		if ( guest && ! connected ) return this.toast( 'Waiting for the host to share the chest.' );
		if ( ! this.unlocked ) {
			this.pointing = false;
			this.lock.open();
		} else if ( ! this.claimed ) {
			this.claimed = true;
			app.toggleDevArmory();
		}
	}

	solve() {
		if ( this.unlocked || this.at.distanceTo( this.session.app.camera.position ) > 3.5 ) return;
		this.pending = !! this.session.guest;
		if ( ! this.pending ) this.unlock();
		this.sync();
	}

	unlock() {
		if ( this.unlocked ) return;
		this.unlocked = true;
		this.pending = false;
		this.lock.close();
		this.toast( this.at.distanceTo( this.session.app.camera.position ) < 4 ?
			'The chest is open. Take your minigun from inside.' : 'Your friend unlocked the west railway chest. A minigun awaits you there.' );
	}

	// The reliable channel carries each keeper’s own signals. Only the host
	// opens the chest. Taking the reward always requires a local interaction.
	sync() {
		const { connected, link, guest } = this.session;
		if ( ! connected ) return;
		const { flag, flight } = this.own;
		link.send( { type: 'kit', flag: flag.visible ? flag.position.toArray() : null, flight,
			...( guest ? { solved: this.pending } : { open: this.unlocked } ) } );
	}

	receive( msg ) {
		const { connected, guest, target, watch } = this.session;
		if ( ! connected ) return;
		if ( guest && msg.open === true ) this.unlock();
		if ( ! guest && msg.solved === true && target?.mode === 'walk' && this.at.distanceTo( target ) < 4 ) {
			this.unlock();
			this.sync();
		}
		const { flag, flight } = msg;
		if ( flag === null || validPoint( flag ) ) {
			this.other.flag.visible = !! flag;
			if ( flag ) this.other.flag.position.fromArray( flag );
		}
		if ( flight === null || ( validPoint( flight?.origin ) && Number.isFinite( flight.yaw ) &&
			Number.isFinite( flight.start ) && Math.abs( watch.hostTime - flight.start ) <= 16 &&
			[ flight.dx, flight.dz ].every( n => Number.isFinite( n ) && Math.abs( n ) <= 2 ) ) ) this.other.flight = flight;
	}

	disconnected() {
		this.other.clear();
		if ( this.session.guest ) {
			// The former guest becomes a solo host with a local clock.
			const { flag, flight } = this.own;
			this.other.flag.visible = flag.visible;
			this.other.flag.position.copy( flag.position );
			if ( flight ) this.other.flight = { ...flight, start: flight.start - this.session.watch.offset };
			this.own.clear();
			if ( this.pending ) this.unlock();
		}
		this.lastPose = this.remotePoint = null;
	}

	writePose( pose ) {
		if ( this.localPoint ) pose.laser = this.localPoint.toArray();
		const gun = this.session.app.devArmory;
		if ( gun?.canUse() && gun.held.visible ) {
			pose.gun = { spin: gun.spin, hit: gun.flash.visible ? gun.impact?.toArray() : null,
				buoys: gun.targets.filter( t => t.mesh.visible ).map( t => t.mesh.position.toArray() ) };
		}
	}

	update( dt, now ) {
		const { app, started, remote, target, watch } = this.session;
		if ( ! started ) return;
		if ( app.input.hit( 'Digit1' ) ) this.use( 'laser' );
		if ( app.input.hit( 'Digit2' ) ) this.use( 'flag' );
		if ( app.input.hit( 'Digit3' ) ) this.use( 'flare' );
		if ( this.lock.active && this.at.distanceTo( app.camera.position ) > 3.5 ) this.lock.close();
		this.chest.update( dt, this.unlocked, this.claimed );
		for ( const signals of this.signals ) signals.update( watch.hostTime );
		if ( app.devArmory?.equipped ) this.pointing = false;
		this.localPoint = this.pointing && app.input.enabled && ! app.ui.ui.photoMode && ! document.hidden ? this.laser.aim() : null;
		// Never keep drawing a beam or firing after the sender stalls. Unlike
		// the smoothed avatar, optional tools must follow the newest packet.
		if ( this.lastPose !== target ) { this.lastPose = target; this.lastSeen = now; }
		const pose = remote && now - this.lastSeen < 1 ? target : null;
		this.remotePoint = validPoint( pose?.laser ) ? this.endpoint.fromArray( pose.laser ) : null;
		const gun = this.unlocked && ! this.remotePoint && pose?.gun;
		this.partnerGun.update( dt, remote, gun, validPoint );
		this.holding = this.remotePoint ? 'laser' : this.partnerGun.group.visible ? 'gun' : null;
	}
}
