import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sampleProfile } from '../src/multiplayer/tour/SurgeProfile.js';
import { ShallowSea } from '../src/weather/ShallowSea.js';
import { FlannanTerrainData } from '../src/world/flannan/FlannanTerrain.js';
import { loadFlannanData } from '../src/world/flannan/FlannanData.js';

globalThis.fetch = async url => new Response( readFileSync( resolve( 'public/terrain/flannan', String( url ).split( '/' ).pop() ) ) );
const terrainData = new FlannanTerrainData( ( await loadFlannanData() ).grids.island );
const { stage, dir } = terrainData.landing( 'west' );
const sea = { size: 1536, res: 160, solver: null }, app = { terrainData, extremeSea: sea };
const rest = sampleProfile( app );
assert.equal( rest.points[ 0 ].d, -360 );
assert.equal( rest.points.at( -1 ).d, 360 );
assert.equal( rest.points[ 0 ].water, 0 );
assert.equal( rest.points.at( -1 ).water, null );
assert.equal( rest.landing.d, 0 );
assert.equal( rest.landing.water, null, 'the west landing cell starts dry' );
assert.ok( rest.points.at( -1 ).bed > 70, 'transect reaches the station plateau' );
assert.equal( sampleProfile( { terrainData } ).points[ 0 ].water, 0, 'preview also works without the desktop solver' );

const f = sea.solver = new ShallowSea( { size: sea.size, res: sea.res, heightAt: ( x, z ) => terrainData.heightAt( x, z ) } );
f.seedTsunami( { x: stage.x + 320 * dir[ 0 ], z: stage.z + 320 * dir[ 1 ], nx: -dir[ 0 ], nz: -dir[ 1 ], amplitude: 34, width: 102 } );
const drawdown = sampleProfile( app );
assert.deepEqual( drawdown.points.map( p => p.bed ), rest.points.map( p => p.bed ) );
assert.ok( drawdown.low < -6 && drawdown.high > 30, 'drawdown and incoming crest are both visible' );
assert.ok( drawdown.points.find( p => p.water === drawdown.low ).flow < 0 );
assert.ok( drawdown.points.find( p => p.water === drawdown.high ).flow > 0 );
assert.deepEqual( sampleProfile( app ), drawdown, 'sampling a paused field does not advance it' );
for ( let i = 0; i < 120; i ++ ) f.update( .1 );
const runup = sampleProfile( app );
assert.ok( runup.landing.water > 20 );
assert.equal( runup.landing.water, f.sample( stage.x, stage.z ).height );
for ( const p of runup.points ) {
	const q = f.sample( stage.x - p.d * dir[ 0 ], stage.z - p.d * dir[ 1 ] );
	assert.equal( p.water ?? 0, q.height );
	assert.ok( Math.abs( p.flow + q.u * dir[ 0 ] + q.v * dir[ 1 ] ) < 1e-5 );
}
sea.solver = null;
assert.deepEqual( sampleProfile( app ), rest, 'reset restores the still-water profile' );
console.log( 'PASS west transect, still water, dry ground, drawdown, flow direction, pause, flooding and reset.' );
