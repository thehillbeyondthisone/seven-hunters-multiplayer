import './headless.mjs';
import assert from 'node:assert/strict';
import { Scene, OrthographicCamera } from '../src/engine/index.js';
import { GPU } from '../src/engine/gpu/GPU.js';
import { RenderTarget } from '../src/engine/gpu/Texture.js';
import { readTexture } from '../src/engine/gpu/Readback.js';
import { MeshRenderer } from '../src/engine/render/MeshRenderer.js';
import { SunShadows } from '../src/engine/render/Shadows.js';
import { setFrameCamera } from '../src/engine/render/Frame.js';
import { TrailBeacons } from '../src/multiplayer/tour/TrailBeacons.js';

await GPU.init( { headless: true } );
GPU.device.pushErrorScope( 'validation' );
new SunShadows();
const renderer = new MeshRenderer(), scene = new Scene();
const camera = new OrthographicCamera( -4.5, 4.5, 1.125, -1.125, .1, 100 );
camera.position.set( 0, 1, 6 );
const sites = Array.from( { length: 6 }, ( _, index ) =>
	( { index, key: 'stop' + index, x: ( index - 2.5 ) * 1.5, y: 0, z: 0 } ) );
const terrainData = { heightAt: ( x, z ) => z * .2 };
const trail = new TrailBeacons( { app: { scene, camera, terrainData } }, sites );
assert.equal( trail.lamps.length, 6 );
const [ first, visited, active ] = trail.lamps;
const initial = first.ring.rotation.y;
trail.update( .25, 'stop2', new Set( [ 'stop1', 'stop2' ] ) );
assert.notEqual( first.ring.rotation.y, initial );
assert.ok( active.mat.uniforms.light.value > first.mat.uniforms.light.value );
assert.ok( visited.mat.uniforms.amber.value > .8 );
for ( const { near, far, body, ring } of trail.lamps ) {
	assert.ok( body.geometry === near && ring.visible );
	assert.equal( ring.geometry, trail.ring );
	assert.ok( near.boundingBox.max.y > 1.9 && near.boundingBox.max.y < 2 );
	assert.ok( near.boundingBox.min.y < -.1, 'downhill foot is planted on the slope' );
	assert.ok( near.index.count + trail.ring.index.count < 30000 && far.index.count < 4500 );
	for ( const a of Object.values( near.attributes ) ) assert.ok( a.array.every( Number.isFinite ) );
}

const W = 768, H = 192;
const target = new RenderTarget( W, H, { colors: [ 'rgba8unorm' ], depth: 'depth32float' } );
function render() {
	GPU.beginFrame();
	setFrameCamera( camera, W, H );
	renderer.render( scene, { camera, kind: 'color', colorViews: [ target.texture.view() ],
		colorFormats: target.formats, clearColors: [ [ 0, 0, 0, 1 ] ],
		depthView: target.depthTexture.view(), depthFormat: 'depth32float', clearDepth: 0 } );
	GPU.submit();
}
render();
await GPU.pipelinesReady();
assert.equal( renderer.stats.pipelines, 1, 'all six instruments share one color pipeline' );
render();
const pixels = new Uint8Array( ( await readTexture( target.texture ) ).data );
const lens = index => pixels.slice( ( 59 * W + 64 + 128 * index ) * 4, ( 59 * W + 64 + 128 * index ) * 4 + 3 );
assert.ok( lens( 0 )[ 1 ] > lens( 0 )[ 0 ] && lens( 0 )[ 2 ] > lens( 0 )[ 0 ], 'unvisited lamp emits teal' );
assert.ok( lens( 1 )[ 0 ] > lens( 1 )[ 2 ], 'visited lamp emits amber' );
camera.position.z = 36;
trail.update( .1, null, new Set() );
assert.ok( trail.lamps.every( l => l.body.geometry === l.far && ! l.ring.visible ) );
render();
camera.position.z = 30;
trail.update( .1, null, new Set() );
assert.ok( trail.lamps.every( l => l.body.geometry === l.far ), 'avoid flicker on the LOD boundary' );
camera.position.z = 26;
trail.update( .1, null, new Set() );
assert.ok( trail.lamps.every( l => l.body.geometry === l.near && l.ring.visible ) );
render();
await GPU.queue.onSubmittedWorkDone();
trail.dispose();
assert.equal( scene.children.length, 0 );
const error = await GPU.device.popErrorScope();
assert.equal( error, null, error?.message );
console.log( 'PASS six numbered trail beacons, animated gimbals, slope contact, GPU lamp colours, shared shader, LOD and disposal.' );
process.exit( 0 );
