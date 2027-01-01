import './headless.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Scene, PerspectiveCamera, Vector3 } from '../src/engine/index.js';
import { GPU } from '../src/engine/gpu/GPU.js';
import { RenderTarget } from '../src/engine/gpu/Texture.js';
import { MeshRenderer } from '../src/engine/render/MeshRenderer.js';
import { SunShadows } from '../src/engine/render/Shadows.js';
import { setFrameCamera } from '../src/engine/render/Frame.js';
import { ChestModel } from '../src/multiplayer/kit/ChestModel.js';

await GPU.init( { headless: true } );
GPU.device.pushErrorScope( 'validation' );
new SunShadows();
const scene = new Scene(), camera = new PerspectiveCamera( 48, 1.5, .05, 100 );
const session = { app: { scene, camera } };
const site = { x: 2, y: 1, z: 3, yaw: Math.PI / 2 };
const renderer = new MeshRenderer();
const target = new RenderTarget( 480, 320, { colors: [ 'rgba8unorm' ], depth: 'depth32float' } );
function draw( count ) {
	GPU.beginFrame();
	setFrameCamera( camera, 480, 320 );
	renderer.render( scene, { camera, kind: 'color', colorViews: [ target.texture.view() ],
		colorFormats: target.formats, clearColors: [ [ 0, 0, 0, 1 ] ],
		depthView: target.depthTexture.view(), depthFormat: 'depth32float', clearDepth: 0 } );
	GPU.submit();
	assert.equal( renderer.stats.draws, count );
}

globalThis.__assetFile = async url => {
	const file = await readFile( 'public' + url );
	return file.buffer.slice( file.byteOffset, file.byteOffset + file.byteLength );
};
const chest = new ChestModel( session, site );
camera.position.set( 34, 2.65, 3 );
chest.update( 0, false, false );
assert.equal( chest.loading, undefined, 'do not request the hidden GLB at a distance' );
assert.ok( chest.case.geometry.index.count + chest.lid.geometry.index.count < 33000 );
camera.position.set( 4, 2.65, 3 );
camera.lookAt( 2, 1.56, 3 );
chest.update( .1, false, false );
draw( 2 );
const hinge = () => new Vector3().setFromMatrixPosition( chest.lid.matrixWorld );
const pin = hinge();
assert.ok( pin.distanceTo( new Vector3( 1.623, 1.565, 3 ) ) < 1e-5 );
await chest.loading;
chest.update( .5, true, false );
draw( 3 );
assert.ok( chest.lid.rotation.x < -.5 && chest.lid.rotation.x > -1.5 );
assert.ok( chest.prize.position.y < .5 );
assert.equal( chest.prize.geometry.index.count / 3, 46772, 'the three original meshes draw together' );
chest.update( .5, true, false );
draw( 3 );
assert.ok( chest.lid.rotation.x < -Math.PI / 2 && hinge().distanceTo( pin ) < 1e-5 );
assert.ok( chest.prize.position.y > .66 );
camera.position.x = 26;
chest.update( 0, true, false );
assert.equal( chest.prize.geometry, chest.simple );
camera.position.x = 4;
chest.update( .1, true, true );
draw( 2 );
assert.equal( chest.prize.visible, false );
assert.equal( renderer.stats.pipelines, 1 );
await GPU.pipelinesReady();
await GPU.queue.onSubmittedWorkDone();
chest.dispose();
assert.equal( scene.children.length, 0 );

globalThis.__assetFile = async () => { throw new Error( 'offline' ); };
const offline = new ChestModel( session, site );
offline.update( 1, true, false );
await offline.loading;
offline.update( .1, true, false );
assert.equal( offline.prize.geometry, offline.simple );
draw( 3 );
await GPU.queue.onSubmittedWorkDone();
offline.dispose();

let complete;
globalThis.__assetFile = () => new Promise( resolve => { complete = resolve; } );
const late = new ChestModel( session, site );
late.update( 1, true, false );
late.dispose();
complete( new ArrayBuffer( 0 ) );
await late.loading;
assert.equal( scene.children.length, 0 );
const error = await GPU.device.popErrorScope();
assert.equal( error, null, error?.message );
console.log( 'PASS strongbox hinge, imported minigun, offline fallback, pickup, LOD, draw count and disposal.' );
process.exit( 0 );
