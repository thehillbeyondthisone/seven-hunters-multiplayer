import assert from 'node:assert/strict';
import { Tour } from '../src/multiplayer/tour/Tour.js';
import { stops } from '../src/multiplayer/tour/Stops.js';
import { Camera } from '../src/engine/scene/Camera.js';
import { Watch } from '../src/multiplayer/Watch.js';
import { peerTick } from '../src/multiplayer/tour/TsunamiDemo.js';
import { trailTarget } from '../src/multiplayer/tour/Trail.js';

const lamps = Object.entries( stops ).map( ( [ key, { beacon: [ x, z ] } ] ) => ( { key, x, y: 80.6, z } ) );
const outside = { x: -19, y: 82, z: 25 };
assert.equal( trailTarget( outside, lamps, new Set() ).waypoint.z, 21, 'lead the walker through the south gate' );
const yard = { x: -9, y: 82, z: 16 };
const { near, destination } = trailTarget( yard, lamps, new Set( [ 'avatar' ] ) );
assert.equal( near.key, 'avatar' );
assert.equal( destination.key, 'wood', 'route to an undiscovered lantern, keep nearby revisits possible' );
assert.equal( trailTarget( { ...yard, y: 92 }, lamps, new Set() ).near, null, 'cannot trigger from high above' );

class Panel {
	prompts = 0;
	prompt() { this.prompts ++; }
	refresh() {}
	render() {}
	fold() {}
	hide() {}
	update() {}
}

class Demo {
	modes = [];
	constructor( session ) { session.created.push( this ); }
	set( mode ) { this.modes.push( mode ); }
	dispose() { assert.ok( ! this.disposed ); this.disposed = true; }
}

// Queue packets in order. An immediate reply inside send() would arrive
// before join() has accepted its local offer, unlike a real data channel.
const packets = [];
function create( guest ) {
	const camera = new Camera();
	const session = {
		guest, connected: true, created: [], moves: [], unlocks: 0, notices: [],
		app: { camera, terrainData: { heightAt: () => 80 }, ui: { ui: { toast: text => session.notices.push( text ) } } },
		moveTo( x, y, z ) { camera.position.set( x, y + 1.62, z ); session.moves.push( [ x, y, z ] ); },
		voice: { unlock() { session.unlocks ++; } },
		link: { send( msg ) { packets.push( { guest, msg: structuredClone( msg ) } ); } },
	};
	session.tour = new Tour( session, Panel );
	return session.tour;
}
const host = create( false ), guest = create( true );
async function deliver() {
	let count = 0;
	while ( packets.length ) {
		assert.ok( ++count < 20, 'tour messages must settle' );
		const packet = packets.shift();
		( packet.guest ? host : guest ).receive( packet.msg );
	}
	await new Promise( resolve => setImmediate( resolve ) );
}

const loaders = Object.entries( stops ).map( ( [ name, stop ] ) => [ name, stop.load ] );
try {
	for ( const stop of Object.values( stops ) ) stop.load = async () => Demo;
	guest.open();
	await deliver();
	assert.equal( host.session.notices.length, 1, 'asking for a guide leaves the host in control' );
	assert.equal( host.active, false );
	host.open();
	host.sync();
	await deliver();
	assert.equal( guest.panel.prompts, 1 );
	assert.deepEqual( [ guest.active, guest.demo, guest.session.moves.length, guest.session.unlocks ], [ false, null, 0, 0 ] );
	assert.equal( host.session.moves.length, 1 );
	host.receive( { id: host.id, event: 'try', stop: 'cargo', mode: 'load' } );
	assert.equal( host.mode, 'near', 'unjoined guest cannot operate exhibits' );

	guest.travel = false;
	guest.join();
	await deliver();
	assert.ok( guest.active && host.following );
	assert.deepEqual( guest.demo.modes, [ 'near' ] );
	assert.equal( guest.session.unlocks, 1 );
	const cargo = guest.demo;
	guest.go( 'air' );
	assert.equal( guest.stop, 'cargo', 'only the host chooses a stop' );
	host.go( 'wood' );
	await deliver();
	assert.ok( cargo.disposed );
	guest.tryMode( 'normals' );
	assert.equal( guest.mode, 'uv', 'guest waits for the host’s decision' );
	await deliver();
	assert.deepEqual( [ host.mode, guest.mode ], [ 'normals', 'normals' ] );
	assert.equal( guest.session.moves.length, 0, 'travel off applies to joining and changing stops' );

	const offer = guest.offer;
	for ( const bad of [ { id: -1 }, { mode: 'constructor' }, { stop: 'cargo' }, { mode: 1 } ] )
		host.receive( { event: 'try', id: host.id, stop: 'wood', mode: 'lit', ...bad } );
	for ( const bad of [ { id: 0 }, { modeAt: 0 }, { modeAt: 99 }, { revision: 1 }, { mark: [ 1, NaN, 0 ] },
		{ mark: [ 1, 2 ] }, { mark: [ 1, 2, 1e6 ] }, { stop: '__proto__' }, { mode: 'load' } ] )
		guest.receive( { ...offer, revision: offer.revision + 1, mode: 'lit', ...bad } );
	assert.equal( guest.offer, offer, 'invalid or stale snapshots cannot replace an accepted offer' );
	assert.equal( host.revision, offer.revision, 'invalid mode requests have no effect' );

	host.pin();
	host.sync();
	await deliver();
	assert.ok( Array.isArray( host.mark ) );
	assert.deepEqual( guest.mark, host.mark );
	host.pin();
	await deliver();
	assert.equal( guest.mark, null );
	assert.deepEqual( guest.demo.modes, [ 'uv', 'normals' ], 'pinning and snapshots do not restart the demo' );

	guest.exit();
	await deliver();
	assert.ok( host.active && ! host.following );
	host.go( 'sound' );
	host.tryMode( 'left' );
	host.sync();
	await deliver();
	assert.equal( guest.panel.prompts, 1, 'periodic snapshots do not nag a guest who left' );
	assert.ok( ! guest.active && ! guest.demo );
	guest.open();
	assert.equal( guest.panel.prompts, 2, 'the guest can reopen the invitation' );
	guest.join();
	await deliver();
	assert.deepEqual( guest.demo.modes, [ 'left' ], 'rejoin picks up the latest mode' );
	assert.equal( guest.session.moves.length, 0 );
	guest.visit();
	assert.equal( guest.session.moves.length, 1, 'a manual visit still works with travel off' );

	const delayed = Promise.withResolvers();
	stops.air.load = () => delayed.promise;
	host.go( 'air' );
	await deliver();
	assert.equal( guest.demo, null );
	host.go( 'avatar' );
	await deliver();
	const avatar = guest.demo, created = guest.session.created.length;
	delayed.resolve( Demo );
	await deliver();
	assert.equal( guest.session.created.length, created, 'a late loader cannot create stale scene resources' );
	assert.equal( guest.demo, avatar );

	// Skew the guest's wall clock and use the same round-trip estimate as the game.
	let time = 100;
	for ( const side of [ host, guest ] ) {
		side.travel = false;
		side.session.surge = { available: true };
		side.session.watch = new Watch( new Map(), () => {}, () => time + ( side === guest ? 827 : 0 ) );
	}
	guest.session.watch.sync( guest.session.watch.now() - .2, time - .1 );
	host.go( 'tsunami' );
	await deliver();
	assert.equal( guest.seaTime, null );
	host.tryMode( 'play' );
	time += 2;
	await deliver();
	assert.equal( guest.seaTime, 2, 'delivery delay is accounted for' );
	guest.tryMode( 'slow' );
	await deliver();
	time += 144;
	assert.equal( guest.seaTime, 38, 'quarter speed lasts beyond normal sandbox expiry' );
	host.tryMode( 'pause' );
	await deliver();
	const oldMode = guest.modeAt;
	guest.setGrid( true );
	await deliver();
	assert.ok( host.grid && guest.grid );
	assert.equal( guest.modeAt, oldMode, 'changing the overlay preserves the paused frame' );
	time += 280;
	guest.tryMode( 'step' );
	await deliver();
	assert.equal( guest.tide.tick, 1141 );
	host.pin();
	host.sync();
	await deliver();
	assert.equal( guest.seaTime, 1141 / 30, 'a pin and a repeated snapshot cannot double-step' );
	const frozen = guest.offer;
	for ( const tide of [ null, { ...frozen.tide, at: Infinity }, { ...frozen.tide, rate: 1 },
		{ ...frozen.tide, tick: -1 }, { ...frozen.tide, tick: .5 }, { ...frozen.tide, tick: 2101 } ] ) {
		guest.receive( { ...frozen, tide, revision: frozen.revision + 1 } );
	}
	assert.equal( guest.offer, frozen, 'invalid playback anchors ignored' );
	guest.session.target = { water: [ host.id, host.modeAt, 1141 ] };
	assert.equal( peerTick( guest.session ), 1141 );
	host.tryMode( 'crest' );
	await deliver();
	assert.equal( peerTick( guest.session ), null, 'stale readings do not imply agreement' );
	assert.equal( guest.seaTime, 18 );
	guest.exit();
	await deliver();
	host.tryMode( 'step' );
	await deliver();
	assert.equal( guest.seaTime, null, 'a nonparticipant can keep exploring' );
	guest.join();
	await deliver();
	assert.equal( guest.tide.tick, 541, 'late join uses the authoritative field time' );
	host.tryMode( 'play' );
	time += 65;
	await deliver();
	assert.equal( guest.seaTime, 70 );
	guest.tryMode( 'play' );
	await deliver();
	assert.equal( guest.seaTime, 0, 'replay after the final tick' );
	host.go( 'avatar' );
	await deliver();
	assert.ok( ! host.tide && ! guest.tide );
	host.exit();
	await deliver();
	assert.ok( avatar.disposed && ! guest.active && ! guest.offer );

	const moves = guest.session.moves.length;
	host.travel = guest.travel = true;
	host.open( true );
	await deliver();
	assert.equal( guest.active, false );
	guest.join();
	await deliver();
	assert.ok( guest.walking && ! guest.demo && ! host.demo );
	guest.discover( 'sound' );
	await deliver();
	assert.equal( host.stop, 'sound' );
	assert.deepEqual( [ ...guest.visited ], [ 'sound' ] );
	host.discover( 'trail' );
	await deliver();
	assert.equal( guest.stop, 'trail' );
	assert.ok( ! guest.demo );
	guest.exit();
	await deliver();
	host.discover( 'tsunami' );
	host.setGrid( true );
	await deliver();
	guest.join();
	await deliver();
	assert.deepEqual( [ ...guest.visited ], [ 'sound', 'tsunami' ] );
	assert.equal( guest.session.moves.length, moves, 'the walking trail never teleports a guest' );
	assert.ok( guest.grid && ! guest.tide );
	guest.discover( 'trail' );
	await deliver();
	assert.ok( ! guest.grid && ! host.grid );
	host.exit();
	await deliver();
	assert.ok( ! guest.walking && ! guest.visited.size );

	host.open();
	await deliver();
	assert.ok( ! guest.active, 'a new tour needs fresh consent' );
	guest.join();
	await deliver();
	for ( const side of [ host, guest ] ) {
		const demo = side.demo;
		side.session.connected = false;
		side.disconnected();
		side.receive( offer );
		assert.ok( demo.disposed && ! side.demo && ! side.active && ! side.following && ! side.offer );
	}
} finally {
	for ( const [ name, load ] of loaders ) stops[ name ].load = load;
}
console.log( 'PASS tour consent, routing, shared discoveries, grid toggles, late joins, stale loads and disconnect.' );
