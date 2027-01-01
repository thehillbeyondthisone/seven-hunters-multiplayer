import assert from 'node:assert/strict';
import { SoundScape } from '../src/audio/SoundScape.js';
import { Voice } from '../src/multiplayer/Voice.js';

// No device, network or browser required. Only the microphone and the receiver
// track are simulated. Run with node test/voice.mjs.
class Track extends EventTarget {
	kind = 'audio';
	readyState = 'live';
	stop() { this.readyState = 'ended'; }
}
globalThis.MediaStream = class {
	constructor( tracks ) { this.tracks = tracks; }
	getAudioTracks() { return this.tracks; }
};
globalThis.Audio = class {
	async play() { assert.ok( this.muted, 'no second, unspatialized playback path' ); }
	pause() {}
};
const calls = [];
Object.defineProperty( globalThis.navigator, 'mediaDevices', { value: {
	getUserMedia( constraints ) {
		assert.equal( constraints.video, false );
		assert.equal( constraints.audio.echoCancellation, true );
		const request = Promise.withResolvers();
		calls.push( request );
		return request.promise;
	},
} } );
function peer() {
	const slots = [];
	return {
		getTransceivers: () => slots,
		addTransceiver( kind, { direction } ) {
			const sender = { track: kind === 'audio' ? null : kind, async replaceTrack( track ) { this.track = track; } };
			const slot = { sender, receiver: { track: new Track() }, direction };
			slots.push( slot );
			return slot;
		},
	};
}
const param = () => ( { setTargetAtTime( value ) { this.value = value; } } );
const node = () => ( { connect( dest ) { this.dest = dest; return dest; }, disconnect() { this.dest = null; } } );
const audio = new SoundScape();
audio.resume = async () => true;
audio.master = node();
let level = .03;
audio.ctx = {
	state: 'running', currentTime: 0,
	createMediaStreamSource: () => node(),
	createAnalyser: () => ( { ...node(), getFloatTimeDomainData( samples ) { samples.fill( level ); } } ),
	createGain: () => ( { ...node(), gain: param() } ),
	createPanner: () => ( { ...node(), positionX: param(), positionY: param(), positionZ: param(),
		orientationX: param(), orientationY: param(), orientationZ: param() } ),
};

const voice = new Voice( { audio } ), pc = peer();
voice.unlock();
voice.attach( pc );
assert.equal( calls.length, 0, 'listening and joining never open the microphone' );
assert.equal( pc.getTransceivers()[ 0 ].direction, 'sendrecv' );
assert.equal( voice.micOn, false );
const start = voice.toggle(), mic = new Track();
assert.equal( voice.pending, true );
calls.at( -1 ).resolve( new MediaStream( [ mic ] ) );
assert.equal( await start, true );
assert.equal( voice.sender.track, mic );
assert.equal( await voice.toggle(), false );
assert.equal( mic.readyState, 'ended', 'muting releases the device immediately' );
assert.equal( voice.sender.track, null );
assert.equal( pc.getTransceivers().length, 1, 'toggles preserve the negotiated audio slot' );

const pose = { x: 4, y: 2, z: 7, yaw: Math.PI / 2, pitch: 0 };
voice.update( .02, pose );
const { pan, gain } = voice.graph;
assert.equal( pan.panningModel, 'HRTF' );
assert.ok( pan.rolloffFactor > 0 && pan.coneOuterGain < 1 );
assert.equal( pan.positionX.value, pose.x );
assert.equal( pan.positionY.value, pose.y - .11 );
assert.equal( pan.positionZ.value, pose.z );
assert.equal( pan.orientationX.value, -1 );
assert.equal( gain.dest, audio.master, 'game mute and limiter apply to voice' );
assert.equal( gain.gain.value, 1 );
assert.equal( voice.speaking, true );
voice.update( .02, pose, true );
assert.equal( pan.rolloffFactor, 0, 'the guide remains audible across aerial viewpoints' );
assert.equal( pan.panningModel, 'HRTF' );
level = 0;
voice.update( .25, pose );
assert.equal( pan.rolloffFactor, .46, 'normal proximity audio returns' );
assert.equal( voice.speaking, false );
voice.update( .02, null );
assert.equal( gain.gain.value, 0, 'hide audio when partner disappears' );

const pending = voice.toggle(), late = new Track();
voice.detach();
calls.at( -1 ).resolve( new MediaStream( [ late ] ) );
assert.equal( await pending, false );
assert.equal( late.readyState, 'ended', 'leaving while the permission prompt is open cancels capture' );
assert.equal( gain.dest, null );

const denied = voice.toggle();
calls.at( -1 ).reject( new Error( 'permission denied' ) );
await assert.rejects( denied, /permission denied/ );
assert.equal( voice.pending, false );
const ready = voice.toggle(), beforeJoining = new Track();
calls.at( -1 ).resolve( new MediaStream( [ beforeJoining ] ) );
assert.equal( await ready, true );
const guest = peer();
const offered = guest.addTransceiver( 'audio', { direction: 'recvonly' } );
voice.attach( guest );
assert.equal( guest.getTransceivers().length, 1, 'answer adopts the existing transceiver' );
assert.equal( offered.direction, 'sendrecv' );
assert.equal( offered.sender.track, beforeJoining );
voice.dispose();
assert.equal( beforeJoining.readyState, 'ended' );
assert.equal( voice.micOn, false );
console.log( 'PASS voice capture, permission cancellation, spatial mix, activity, renegotiation-free toggles and cleanup.' );
