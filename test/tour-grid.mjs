// Render the water fragment's actual grid module on a calibrated patch.
// Each cell spans 64 px. The second view turns the camera by a quarter turn.
import './headless.mjs';
import assert from 'node:assert/strict';
import { GPU, FullscreenPass, RenderTarget, readTexture } from '../src/engine/webgpu.js';
import { G } from '../src/engine/render/Frame.js';
import { ExtremeSea } from '../src/weather/ExtremeSea.js';

await GPU.init( { headless: true } );
GPU.syncPipelines = true;
GPU.device.pushErrorScope( 'validation' );
const sea = new ExtremeSea( {
	scene: { add() {} }, terrainGPU: {},
	terrainData: { heightAt: () => -20, landing: () => ( { stage: { x: 0, z: 0 }, dir: [ 0, -1 ] } ) },
} );
const size = 256;
const target = new RenderTarget( size, size, { colors: [ 'rgba8unorm' ] } );
const pass = new FullscreenPass( {
	label: 'Tour grid', modules: [ sea.gridModule ], colorFormats: [ 'rgba8unorm' ],
	code: `
fn fragment( in: FSIn ) -> vec4f {
	let at = select( in.uv, vec2f( in.uv.y, 1. - in.uv.x ), frame.time > .5 );
	return vec4f( extremeSeaGrid( vec3f( .04, .08, .12 ), at * 38.4 ), 1. );
}`,
} );
async function render( turn = false ) {
	G.time.value = turn ? 1 : 0;
	GPU.beginFrame();
	pass.render( { colorViews: [ target.texture ] } );
	GPU.submit();
	await GPU.queue.onSubmittedWorkDone();
	return new Uint8Array( ( await readTexture( target.texture ) ).data );
}
const rgb = ( image, x, y ) => image.subarray( 4 * ( y * size + x ), 4 * ( y * size + x ) + 3 );
const plain = await render();
sea.setGrid( true );
const idle = await render();
const error = await GPU.device.popErrorScope();
assert.equal( error, null, error?.message );
GPU.device.pushErrorScope( 'validation' );
assert.ok( sea.gridVisible && ! sea.active );
for ( const x of [ 64, 128, 192 ] ) {
	assert.ok( rgb( idle, x, 30 )[ 1 ] > rgb( plain, x, 30 )[ 1 ] + 10, '9.6 m boundary' );
	assert.deepEqual( rgb( idle, x - 32, 30 ), rgb( plain, x - 32, 30 ), 'no motion at rest' );
}

// Two known cell velocities, one stagnant cell and one dry cell containing
// a nonzero velocity. ShallowSea packs the two flow axes in channels Y and Z.
sea.launch( 'tsunami' );
const field = sea.solver.field, i = 4 * ( 80 * sea.res + 80 );
field.fill( 0 );
field.set( [ 0, 2, 0, 8, 0, 0, 16, 8, 0, 0, 0, 8, 0, 10, 0, 0 ], i );
sea.data.write( field );
const flow = await render();
assert.deepEqual( await render(), flow, 'unchanged solver data stays still' );
sea.probeCell( 4.8, 4.8 );
const inspected = await render();
assert.ok( rgb( inspected, 0, 28 )[ 0 ] > rgb( flow, 0, 28 )[ 0 ] + 180, 'active cell has a gold outline' );
assert.deepEqual( rgb( inspected, 64, 28 ), rgb( flow, 64, 28 ), 'no highlight on adjacent cells' );
sea.probeCell();
assert.ok( rgb( flow, 32, 32 )[ 2 ] > 190, 'aqua current' );
assert.ok( rgb( flow, 96, 32 )[ 0 ] > 200 && rgb( flow, 96, 32 )[ 2 ] < 90, 'gold fast current' );
for ( const x of [ 160, 224 ] ) assert.deepEqual( rgb( flow, x, 32 ), rgb( idle, x, 32 ), 'no stagnant or dry arrows' );
// More ink lies on the arrowhead side than the tail, regardless of stroke width.
function direction( image, cx, cy ) {
	let dx = 0, dy = 0;
	for ( let y = -16; y < 16; y ++ ) for ( let x = -16; x < 16; x ++ ) {
		const weight = Math.max( 0, rgb( image, cx + x, cy + y )[ 1 ] - 100 );
		dx += ( x + .5 ) * weight;
		dy += ( y + .5 ) * weight;
	}
	assert.ok( Math.hypot( dx, dy ) > 500 );
	return Math.abs( dx ) > Math.abs( dy ) ? ( dx > 0 ? 'right' : 'left' ) : ( dy > 0 ? 'down' : 'up' );
}
assert.equal( direction( flow, 32, 32 ), 'right', 'head points along +X' );
assert.equal( direction( flow, 96, 32 ), 'down', 'head points along +Z' );
const rotated = await render( true );
assert.equal( direction( rotated, 224, 32 ), 'down', 'view rotation carries the +X arrow' );
field[ i + 1 ] = -2;
sea.data.write( field );
assert.equal( direction( await render(), 32, 32 ), 'left', 'a stepped field updates without a camera move' );
sea.reset();
assert.deepEqual( await render(), idle, 'reset ignores the old GPU field' );
sea.setGrid( false );
assert.deepEqual( await render(), plain, 'disabling the grid restores the original color' );
const validation = await GPU.device.popErrorScope();
assert.equal( validation, null, validation?.message );
console.log( 'PASS tour water grid, flow direction, camera rotation, speed, dry cells, reset and toggle.' );
process.exit( 0 );
