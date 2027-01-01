import './headless.mjs';
import assert from 'node:assert/strict';
import { Group, Mesh, PlaneGeometry, Scene, PerspectiveCamera, Vector3 } from '../src/engine/index.js';
import { G, GPU, LAYERS, MeshRenderer, RenderTarget, basicMaterial, readTexture, setFrameCamera } from '../src/engine/webgpu.js';
import { Laser } from '../src/multiplayer/kit/Laser.js';
import { SunShadows } from '../src/engine/render/Shadows.js';

const w = 384, h = 216;
const scene = new Scene(), camera = new PerspectiveCamera( 60, w / h, .1, 2000 );
const app = { scene, camera, terrainData: { heightAt: () => 1 } };
const group = new Group();
group.position.set( -.85, 1.65, -2 );
const partner = { group, model: { nodeWorld( name, v ) {
	assert.equal( name, 'Bip01 R Hand' );
	return v.set( 0, 0, 0 );
} } };
const session = { app, partner, remote: { x: -1, y: 2, z: -1, yaw: 0 } };
const laser = new Laser( session );
camera.position.set( 0, 2, 0 );
camera.lookAt( 0, 1, -2 );
assert.ok( laser.aim().distanceTo( new Vector3( 0, 1, -2 ) ) < .001 );
app.extremeSea = { active: true, sample: () => ( { height: 1.5 } ) };
assert.ok( laser.aim().distanceTo( new Vector3( 0, 1.5, -1 ) ) < .001 );
app.colliders = { raycast: () => .5 };
assert.ok( Math.abs( laser.aim().distanceTo( camera.position ) - .5 ) < .001 );
camera.lookAt( 0, 2, -5 );

// The CPU collider is deliberately wrong. Only the visible geometry in
// scene depth should determine the result after the first asynchronous map.
await GPU.init( { headless: true } );
new SunShadows();
GPU.syncPipelines = true;
GPU.device.pushErrorScope( 'validation' );
const rt = new RenderTarget( w, h, { colors: [ 'rgba8unorm', 'rgba16float', 'rgba8unorm' ], depth: 'depth32float' } );
const renderer = new MeshRenderer();
app.sceneRenderer = { sceneRT: rt };
const wall = new Mesh( new PlaneGeometry( 30, 20 ), basicMaterial( { color: [ .05, .05, .05 ] } ) );
wall.position.set( 0, 2, -5 );
scene.add( wall );

async function draw( expected, remote ) {
	GPU.beginFrame();
	const local = laser.aim();
	assert.ok( Math.abs( local.z + expected ) < .001, `expected ${ expected } m, got ${ -local.z }` );
	laser.update( 1 / 60, local, remote );
	setFrameCamera( camera, w, h, { jitterX: .38, jitterY: -.24 } );
	scene.updateMatrixWorld();
	const pass = { camera, kind: 'main', colorViews: rt.textures.map( t => t.view() ), colorFormats: rt.formats,
		depthView: rt.depthTexture.view(), depthFormat: 'depth32float' };
	renderer.render( scene, { ...pass, layerMask: 1 << LAYERS.OPAQUE, clearDepth: 0,
		clearColors: [ [ 0, 0, 0, 1 ], [ 0, 0, 0, 0 ], [ 0, 0, 0, 0 ] ] } );
	renderer.render( scene, { ...pass, late: true, layerMask: 1 << LAYERS.TRANSPARENT } );
	GPU.submit();
	const rgba = new Uint8Array( ( await readTexture( rt.texture ) ).data );
	const validation = await GPU.device.popErrorScope();
	assert.equal( validation, null, validation?.message );
	GPU.device.pushErrorScope( 'validation' );
	let coral = 0, turquoise = 0;
	for ( let i = 0; i < rgba.length; i += 4 ) {
		// Exclude the warm brass bands on the holder's sight in the lower right.
		if ( i / 4 % w < w * .66 && rgba[ i ] > rgba[ i + 1 ] + 45 ) coral ++;
		if ( rgba[ i + 1 ] > rgba[ i ] + 45 ) turquoise ++;
	}
	return { coral, turquoise, center: rgba[ ( w * h / 2 + w / 2 ) * 4 ] };
}

const remote = new Vector3( -1.6, 2.25, -5 );
await draw( .5, remote );
const day = await draw( 5, remote );
assert.ok( day.coral > 90 && day.turquoise > 50 && day.center > 220, JSON.stringify( day ) );
assert.ok( laser.remote.material.uniforms.hand.value.equals( laser.theirs.position ) );
assert.ok( Math.abs( laser.theirs.position.distanceTo( group.position.clone().add( new Vector3( 0, .028, 0 ) ) ) - .167 ) < .001 );
session.guest = true;
G.night.value = 1;
wall.position.z = -7;
wall.rotation.y = .4; // TAA jitter must not shift the hit along a sloped surface.
const night = await draw( 5, remote );
assert.ok( night.coral > 30 && night.turquoise > 50, JSON.stringify( night ) );
const solo = await draw( 7, null );
assert.equal( solo.coral, 0 );
assert.ok( solo.turquoise > 50 );

// Bring a wall in front of both beams before the range has caught up. Only
// the holder should see the reticle. The new wall must win over the old hit.
wall.position.z = -.25;
wall.rotation.y = 0;
const close = await draw( 7, remote );
assert.equal( close.coral, 0 );
assert.ok( close.turquoise > 50 );
await draw( .25, null );
camera.lookAt( 15, 2, 0 );
GPU.beginFrame();
assert.ok( laser.aim().distanceTo( new Vector3( .5, 2, 0 ) ) < .001, 'ignore old depth after a camera cut' );
laser.update( 0, null, null );
assert.ok( ! laser.remote.visible && ! laser.local.visible );
laser.dispose();
GPU.submit(); // release a queued sample safely even if leaving mid-frame
await GPU.queue.onSubmittedWorkDone();
assert.deepEqual( scene.children, [ wall ] );
const validation = await GPU.device.popErrorScope();
assert.equal( validation, null, validation?.message );
console.log( 'PASS laser GPU depth, camera centre, day/night visibility, ownership and disconnect.', { day, night } );
process.exit( 0 );
