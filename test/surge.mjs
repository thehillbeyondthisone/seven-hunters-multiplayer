import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ExtremeSea } from '../src/weather/ExtremeSea.js';
import { Surge, SURGE_DURATION } from '../src/multiplayer/Surge.js';
import { HZ, SECOND } from '../src/multiplayer/SurgeTime.js';
import { FlannanTerrainData } from '../src/world/flannan/FlannanTerrain.js';
import { loadFlannanData } from '../src/world/flannan/FlannanData.js';

// Real island and solver. Intercept the storage upload, audio and spray to
// verify their inputs without needing a GPU, audio device or second machine.
globalThis.fetch = async url => new Response( readFileSync( resolve( 'public/terrain/flannan', String( url ).split( '/' ).pop() ) ) );
const terrain = new FlannanTerrainData( ( await loadFlannanData() ).grids.island );
const west = terrain.landing( 'west' );
function keeper( res ) {
	const audio = [], particles = [];
	const app = {
		terrainData: terrain, terrainGPU: { module: {} }, scene: { add() {} },
		camera: { position: { ...west.top, y: 40 } },
		spray: { emit: ( ...args ) => particles.push( args ) },
		audio: { enabled: true, ctx: { currentTime: 1 }, _shotAt: ( ...args ) => audio.push( args ) },
	};
	const sea = app.extremeSea = new ExtremeSea( app );
	if ( res ) sea.res = res;
	sea.data.write = field => { assert.equal( field, sea.solver.field ); };
	return { sea, surge: new Surge( app ), audio, particles };
}

const compact = new Surge( { extremeSea: null } );
compact.update( .01, 1 );
assert.equal( compact.available, false );
assert.equal( compact.active, false );

const a = keeper( 40 ), b = keeper( 40 );
for ( let i = 0; i <= 45 * 60; i ++ ) a.surge.update( 1 / 60, i / 60 );
b.surge.update( .05, 44 );
assert.equal( b.surge.status, 'Syncing waves' );
assert.equal( b.audio.length, 0, 'no audio barrage during late join' );
for ( let frame = 0; frame < 250 && b.sea.age < 44; frame ++ ) b.surge.update( .05, 44 );
assert.equal( b.sea.age, 44 );
for ( let i = 1; i <= 20; i ++ ) b.surge.update( .05, 44 + i / 20 );
assert.deepEqual( b.sea.solver.field, a.sea.solver.field, 'late join converges to the same field across render rates' );
b.surge.update( .01, 0 );
assert.equal( b.sea.age, 0 );
assert.equal( b.sea.tsunamiHeight, 34 );
b.surge.update( .01, null );
assert.equal( b.sea.active, false );
assert.equal( b.sea.tsunamiHeight, 10 );
b.sea.launch( 'tsunami', { height: 17 } );
b.surge.update( .1, null );
assert.equal( b.sea.age, .1, 'idle controller allows local sea events' );

// Compare a late tour pause with a keeper who ran straight to the requested
// tick. The second pulse replaces the solver buffers' contents at tick 540.
{
	const reference = keeper( 40 ), visitor = keeper( 40 ), { surge, sea } = visitor;
	const expected = new Map();
	let buffers;
	for ( let tick = 0; tick <= SECOND + 4; tick ++ ) {
		reference.surge.update( 1 / HZ, tick / HZ );
		surge.update( 1 / HZ, tick / HZ, true );
		if ( tick === 505 ) assert.equal( surge.tick, tick, 'an integral tick survives a seconds round trip' );
		if ( tick === 30 ) buffers = surge.history.map( snapshot => snapshot.h );
		if ( tick >= SECOND - 1 && tick <= SECOND + 1 ) {
			const { field, time } = reference.sea.solver;
			expected.set( tick, { field: field.slice(), time, height: reference.sea.tsunamiHeight } );
		}
	}
	assert.equal( surge.history.length, 2 );
	assert.ok( surge.history.every( ( snapshot, i ) => snapshot.h === buffers[ i ] ), 'checkpoint storage is reused' );
	const f = sea.solver, advance = f.update.bind( f );
	let steps = 0, uploads = 0, displayed;
	f.update = dt => { steps ++; advance( dt ); };
	sea.data.write = field => { uploads ++; displayed = field.slice(); };
	const effects = () => [ visitor.audio.length, visitor.particles.length ];
	const beforePause = effects();
	function freeze( tick ) {
		for ( let frame = 0; frame < 3; frame ++ ) {
			steps = 0;
			surge.update( .1, tick / HZ, true, true );
			assert.ok( steps <= 6, 'rollback obeys the per-frame solver budget' );
			assert.ok( sea.solver === f, 'a nearby correction keeps the existing solver' );
			if ( surge.tick === tick ) break;
		}
		const state = expected.get( tick );
		assert.equal( surge.tick, tick );
		assert.equal( sea.age, tick / HZ );
		assert.equal( f.time, state.time );
		assert.equal( sea.tsunamiHeight, state.height );
		assert.deepEqual( f.field, state.field, 'velocity and depth match uninterrupted playback' );
		assert.deepEqual( displayed, state.field, 'the restored field also reaches the renderer' );
	}
	freeze( SECOND );
	assert.deepEqual( [ steps, uploads ], [ 0, 1 ], 'an exact checkpoint pause only needs one field upload' );
	freeze( SECOND );
	assert.equal( uploads, 1, 'holding still schedules no more work' );
	freeze( SECOND - 1 );
	freeze( SECOND );
	assert.equal( steps, 1, 'one step injects the main pulse exactly once' );
	freeze( SECOND + 1 );
	assert.deepEqual( effects(), beforePause, 'frozen playback emits no new audio or spray' );

	surge.update( .01, null, true );
	assert.ok( ! sea.active && ! surge.history.length );
	assert.equal( sea.tsunamiHeight, 10 );
	surge.update( .01, 4 / HZ );
	const sandbox = sea.solver;
	surge.update( .01, 3 / HZ );
	assert.equal( surge.tick, 4, 'the sandbox still ignores small clock jitter' );
	surge.update( .01, 3 / HZ, true, true );
	assert.ok( sea.solver !== sandbox && surge.tick === 3, 'tour takes over even at a similar timestamp' );
	const tour = sea.solver;
	surge.update( .01, 3 / HZ );
	assert.ok( sea.solver !== tour && ! surge.history.length, 'returning to the sandbox clears tour state' );
	surge.update( .01, null, true );
	assert.equal( sea.active, false, 'an idle tour also overrides a running sandbox wave' );
}

const { sea, surge, audio, particles } = keeper();
const offshore = d => sea.sample( west.stage.x + d * west.dir[ 0 ], west.stage.z + d * west.dir[ 1 ] ).height;
const heights = new Set();
for ( let i = 0; i < SURGE_DURATION * 10; i ++ ) {
	surge.update( .1, i / 10 );
	heights.add( sea.tsunamiHeight );
	if ( i % 10 === 0 ) assert.ok( sea.solver.field.every( Number.isFinite ) && sea.solver.h.every( h => h >= 0 ) );
	if ( i === 40 ) assert.ok( offshore( 50 ) < -2, 'water withdraws before impact' );
	if ( i === 120 ) assert.ok( offshore( 0 ) > 20, 'first crest overtops West Landing' );
	if ( i === 180 ) assert.ok( offshore( 0 ) > 10, 'adding the second pulse retains the first flood' );
	if ( i === 270 ) assert.ok( sea.sample( 0, 0 ).height > terrain.heightAt( 0, 0 ) + 5, 'main crest floods the station' );
	if ( i === 430 ) assert.ok( offshore( 0 ) > 45, 'third crest reaches the landing' );
}
assert.deepEqual( [ ...heights ], [ 34, 160, 96 ] );
assert.ok( audio.some( a => a[ 0 ] === 'surf_crash' ) && audio.some( a => a[ 0 ] === 'surf_backwash' ) );
assert.ok( Math.abs( audio[ 0 ][ 2 ] - audio[ 5 ][ 2 ] ) > 100, 'spatial sound follows the moving front' );
assert.ok( particles.length > 0 && particles.every( ( [ p, v, count ] ) => p.y > 1 && v.y > 0 && count > 0 ) );
assert.ok( Math.abs( offshore( 50 ) ) < .1, 'residual water drains before cutoff' );
surge.update( .1, SURGE_DURATION );
assert.equal( surge.active, false );
assert.equal( surge.progress, 1 );
assert.equal( sea.params.fields.enabled.value, 0 );
assert.equal( sea.solver, null );
console.log( 'PASS shared tsunami train, drawdown, island flooding, spatial breakers, late join, restart and recovery.' );
