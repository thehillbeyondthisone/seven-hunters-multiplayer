import assert from 'node:assert/strict';
import { Group, Vector3 } from '../src/engine/index.js';
import { KeeperKit } from '../src/multiplayer/kit/KeeperKit.js';
import { Signals } from '../src/multiplayer/kit/Signals.js';

const at = new Vector3( -160, 52, 37.12 );
const make = guest => {
	const camera = { position: at.clone().add( new Vector3( 0, 1, -2 ) ) };
	const app = { scene: new Group(), camera, player: { yaw: Math.PI }, ui: { ui: { toast() {} } }, input: { enabled: true },
		terrainData: { heightAt: () => 51.5 }, colliders: { groundHeightAt: () => -Infinity }, toggleDevArmory() { this.taken = true; } };
	const session = { app, guest, connected: true, started: true, watch: { hostTime: 150, offset: guest ? 100 : 0 } };
	return Object.assign( Object.create( KeeperKit.prototype ), {
		session, at, lock: { close() {}, open() { this.active = true; } }, unlocked: false, claimed: false,
		signals: [ new Signals( app, false ), new Signals( app, true ) ],
	} );
};
const host = make( false ), guest = make( true );
function connect( a, b ) { a.session.link = { send: msg => b.receive( structuredClone( msg ) ) }; }
connect( host, guest );
connect( guest, host );
guest.use( 'flag' );
assert.ok( host.other.flag.visible && ! host.own.flag.visible );
assert.deepEqual( host.other.flag.position, guest.own.flag.position );
host.receive( { flag: [ '1', 2, 3 ], flight: { origin: null }, open: true, solved: true } );
assert.deepEqual( host.other.flag.position, guest.own.flag.position );
assert.equal( host.other.flight, null );
assert.equal( host.unlocked, false, 'remote cannot unlock without being present' );
host.use( 'flag' );
guest.use( 'flag' );
assert.ok( guest.other.flag.visible && ! host.other.flag.visible );
guest.use( 'flare' );
for ( const time of [ 150, 152, 153, 159 ] ) {
	host.other.update( time );
	guest.own.update( time );
	assert.deepEqual( host.other.flare.position, guest.own.flare.position );
	assert.equal( host.other.chute.visible, time > 152.5 );
}

host.session.target = { ...guest.session.app.camera.position, mode: 'walk' };
guest.solve();
assert.ok( host.unlocked && guest.unlocked && ! guest.pending );
assert.ok( ! guest.claimed && ! host.claimed );
guest.interact();
assert.ok( guest.claimed && guest.session.app.taken && ! host.claimed );
const late = make( true );
connect( host, late );
host.sync();
assert.ok( late.unlocked && ! late.claimed && late.other.flag.visible );
late.interact();
assert.ok( late.claimed && ! host.claimed );
guest.disconnected();
guest.session.guest = false;
assert.ok( ! guest.other.flag.visible && ! guest.own.flag.visible );
guest.own.update( 59 );
assert.deepEqual( guest.own.flare.position, host.other.flare.position, 'correct local clock on disconnect' );
guest.own.update( 63 );
assert.ok( ! guest.own.chute.visible && ! guest.own.flare.visible && ! guest.own.flight );
console.log( 'PASS owner signals, shared flare clock, chest proximity, personal pickup, late join and disconnect.' );
