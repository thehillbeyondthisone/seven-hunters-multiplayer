import assert from 'node:assert/strict';
import { Camera } from '../src/engine/scene/Camera.js';
import { SoundDemo } from '../src/multiplayer/tour/SoundDemo.js';

// Check routing, cleanup and listener-relative motion without a device.
function node( properties = {} ) {
	return {
		...properties,
		outputs: new Set(),
		connect( dest ) { this.outputs.add( dest ); return dest; },
		disconnect( dest ) { if ( dest ) assert.ok( this.outputs.delete( dest ) ); else this.outputs.clear(); },
	};
}
const ctx = {
	currentTime: 0, sampleRate: 44100,
	createBuffer( channels, size ) {
		assert.equal( channels, 1 );
		const data = new Float32Array( size );
		return { getChannelData: () => data };
	},
	createBufferSource: () => node( {
		start() { this.started = true; },
		stop( t ) { this.end = t; this.onended(); },
	} ),
	createGain: () => node( { gain: { setValueAtTime() {}, linearRampToValueAtTime( target ) { this.value = target; } } } ),
};
const audio = {
	ctx, enabled: true, volume: .8, muted: false, master: node(),
	_panner( dest, refDistance, rolloffFactor ) {
		const pan = node( { positionX: {}, positionY: {}, positionZ: {}, refDistance, rolloffFactor } );
		pan.connect( dest );
		return pan;
	},
};
const camera = new Camera();
camera.position.set( -10, 80, 15 );
const voice = { graph: null, toggle() { assert.fail( 'the tour never requests a microphone' ); } };
const session = { app: { audio, camera }, voice, connected: false };
const demo = new SoundDemo( session );
assert.equal( demo.mode, 'off' );
assert.ok( ! demo.playing );
demo.set( 'left' );
const { source, pan, gain } = demo.playing;
assert.ok( source.started && source.loop );
assert.ok( source.outputs.has( pan ) && pan.outputs.has( gain ) && gain.outputs.has( audio.master ) );
assert.equal( pan.positionX.value, -13 );
assert.equal( demo.info(), '3.0 m · 90° left' );
const samples = source.buffer.getChannelData( 0 );
assert.ok( samples.some( v => Math.abs( v ) > .1 ) && samples.every( v => Math.abs( v ) < .5 ) );
demo.set( 'right' );
assert.ok( source.end < .01 && gain.gain.value === 0 && ! gain.outputs.size, 'stop ringing immediately on a switch' );
assert.equal( demo.position.x, -7 );
assert.equal( demo.info(), '3.0 m · 90° right' );
demo.set( 'near' );
assert.equal( demo.position.z, 13 );
demo.set( 'far' );
assert.equal( demo.position.z, -21 );
assert.equal( demo.playing.pan.distanceModel, 'exponential' );
assert.equal( demo.playing.pan.rolloffFactor, .46 );
demo.set( 'orbit' );
for ( const bearing of [ 'ahead', '90° right', 'behind', '90° left', 'ahead' ] ) {
	demo.update( .016 );
	assert.equal( demo.info(), '3.0 m · ' + bearing );
	ctx.currentTime += 2.5;
}
demo.set( 'fixed' );
camera.position.z += 2;
camera.rotation.y = Math.PI / 2;
demo.update( .016 );
assert.equal( demo.position.z, 10 );
assert.equal( demo.info(), '7.0 m · 90° right' );
demo.set( 'center' );
assert.equal( demo.playing.pan, null );
assert.ok( demo.playing.source.outputs.has( demo.playing.gain ) );
audio.muted = true;
demo.update( .016 );
assert.equal( demo.playing, null );
audio.muted = false;
demo.update( .016 );
assert.equal( demo.mode, 'off', 'unmuting does not restart a cue' );

demo.set( 'voice-center' );
assert.equal( demo.info(), 'Waiting for a friend' );
session.connected = true;
session.remote = { x: 2, y: 80, z: 15, mic: false };
const meter = node(), hrtf = node( { gain: .87 } ), gate = node( { gain: .69 } );
meter.connect( hrtf ).connect( gate ).connect( audio.master );
voice.graph = { meter, pan: hrtf, gain: gate };
demo.update( .016 );
assert.equal( demo.info(), 'Friend’s mic is off' );
const [ mono ] = meter.outputs;
assert.equal( mono.channelCount, 1 );
assert.ok( mono.outputs.has( gate ) && gate.outputs.has( audio.master ) );
session.remote.mic = true;
demo.set( 'voice' );
assert.deepEqual( [ ...meter.outputs ], [ hrtf ] );
assert.ok( hrtf.outputs.has( gate ) && ! mono.outputs.size );
assert.equal( hrtf.gain, .87 );
assert.equal( gate.gain, .69 );
demo.set( 'voice-center' );
session.connected = false;
demo.update( .016 );
assert.equal( demo.mode, 'off' );
assert.ok( meter.outputs.has( hrtf ) );
demo.set( 'orbit' );
demo.dispose();
assert.equal( demo.playing, null );
assert.equal( demo.buffer, null );
console.log( 'PASS tour bell directions, distance, orbit, fixed anchor, mute and voice A/B cleanup.' );
