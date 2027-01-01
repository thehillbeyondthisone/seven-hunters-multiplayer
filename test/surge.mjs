import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ExtremeSea } from '../src/weather/ExtremeSea.js';
import { Surge, SURGE_DURATION } from '../src/multiplayer/Surge.js';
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
