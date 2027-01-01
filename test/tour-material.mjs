import './headless.mjs';
import assert from 'node:assert/strict';
import { writePNG } from './headless.mjs';
import { GPU, RenderTarget, readTexture, MeshRenderer, FullscreenPass, SunShadows } from '../src/engine/webgpu.js';
import { setFrameCamera, G } from '../src/engine/render/Frame.js';
import { Scene, PerspectiveCamera } from '../src/engine/index.js';
import { VillageTextures } from '../src/world/village/TextureBaker.js';
import { createStationTimber, createStationIron } from '../src/world/flannan/StationMaterials.js';
import { MaterialDemo } from '../src/multiplayer/tour/MaterialDemo.js';

await GPU.init( { headless: true } );
GPU.syncPipelines = true;
GPU.device.pushErrorScope( 'validation' );
const textures = new VillageTextures(), scene = new Scene();
textures.addStationSurfaces();
const materials = { stationTimber: createStationTimber( textures.textures ), hard: createStationIron( textures.textures ) };
const demo = new MaterialDemo( { app: { village: { textures, materials }, scene } } );
assert.equal( demo.study.bindings.tourPigment.texture, textures.textures.indoorWoodA );
assert.equal( demo.study.bindings.tourRelief.texture, textures.textures.indoorWoodN );
assert.deepEqual( demo.maps.map( t => [ t.width, t.height, t.format, t.mipLevelCount ] ),
	[ [ 1024, 512, 'rgba8unorm', 11 ], [ 1024, 512, 'rgba8unorm', 11 ] ] );
assert.match( demo.info(), /5.33 MiB/ );
demo.set( 'grain' );
assert.match( demo.info(), /4 MiB raw/ );

const W = 960, H = 540, camera = new PerspectiveCamera( 65, W / H, .1, 1000 );
camera.position.set( 5.48, 82.22, 16.25 );
camera.lookAt( 6, 81.95, 14 );
const rt = new RenderTarget( W, H, { colors: [ 'rgba16float', 'rgba16float', 'rgba8unorm' ], depth: 'depth32float' } );
const ldr = new RenderTarget( W, H, { colors: [ 'rgba8unorm' ] } );
const renderer = new MeshRenderer(), shadows = new SunShadows( { size: 512 } );
G.skyIrradiance.value.setRGB( .6, .7, .9 );
G.sunColor.value.setRGB( 2.6, 2.3, 1.9 );
G.sunDir.value.set( .2, .45, .9 ).normalize();
const tonemap = new FullscreenPass( { label: 'timber rack test', colorFormats: [ 'rgba8unorm' ],
	bindings: { hdr: { texture: () => rt.texture } },
	code: 'fn fragment( in: FSIn ) -> vec4f { let c = textureLoad( hdr, vec2i( in.pos.xy ), 0 ).rgb; return vec4f( linearToSrgb( sat3( c ) ), 1.0 ); }',
} );
const frames = [];
for ( const mode of [ 'uv', 'grain', 'normals', 'lit', 'lit' ] ) {
	demo.set( mode );
	demo.update( frames.length === 4 ? 1.2 : 0 );
	GPU.beginFrame();
	setFrameCamera( camera, W, H );
	shadows.render( scene, renderer, shadows.update( camera, G.sunDir.value ) );
	renderer.render( scene, { camera, kind: 'main', colorViews: rt.textures.map( t => t.view() ), colorFormats: rt.formats,
		clearColors: [ [ .03, .07, .1, 1 ], [ 0, 0, 0, 0 ], [ 0, 0, 0, 0 ] ], depthView: rt.depthTexture.view(), depthFormat: 'depth32float', clearDepth: 0 } );
	tonemap.render( { colorViews: [ ldr.texture ] } );
	GPU.submit();
	await GPU.queue.onSubmittedWorkDone();
	const frame = new Uint8Array( ( await readTexture( ldr.texture ) ).data );
	if ( process.argv.includes( '--review' ) ) writePNG( 'tmp/tour-material-' + frames.length + '.png', W, H, frame );
	frames.push( frame );
}
const error = await GPU.device.popErrorScope();
assert.equal( error, null, error?.message );
assert.ok( textures.baked );
for ( let frame = 1; frame < frames.length; frame ++ ) {
	const changed = [ 0, 0 ];
	for ( let i = 0; i < W * H; i ++ ) {
		if ( Math.abs( frames[ frame ][ i * 4 ] - frames[ frame - 1 ][ i * 4 ] ) > 3 )
			changed[ Number( i % W >= W / 2 ) ] ++;
	}
	assert.ok( changed[ 1 ] > 1500, 'visible layer / raking light change on the right' );
	assert.ok( changed[ 0 ] < 150, 'reference timber remains unchanged' );
}
demo.dispose();
assert.equal( scene.children.length, 0 );
assert.ok( textures.textures.indoorWoodA.gpu, 'station maps retained after tour' );
textures.dispose();
console.log( 'PASS native WebGPU timber rack, four layer views, raking light, shared GPU maps, byte counts and cleanup.' );
process.exit( 0 );
