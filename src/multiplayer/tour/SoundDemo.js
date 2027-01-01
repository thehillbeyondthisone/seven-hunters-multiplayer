import { Vector3 } from '../../engine/index.js';

const modes = new Set( [ 'left', 'right', 'near', 'far', 'orbit', 'fixed', 'center', 'voice', 'voice-center' ] );
const turn = Math.PI * 2;

// Shorten the station warning bell for an A/B comparison. One identical,
// local strike every 1.25 seconds gives eight bearings per clockwise lap.
function bell( ctx ) {
	const buffer = ctx.createBuffer( 1, Math.round( ctx.sampleRate * 1.25 ), ctx.sampleRate );
	const samples = buffer.getChannelData( 0 );
	for ( const [ hz, gain, decay ] of [ [ 590, .08, .22 ], [ 1180, .21, .18 ], [ 2710, .12, .11 ], [ 4130, .08, .065 ] ] ) {
		for ( let i = 0; i < samples.length; i ++ ) {
			const t = i / ctx.sampleRate;
			samples[ i ] += Math.sin( turn * hz * t ) * gain * Math.min( 1, t / .003, ( 1.25 - t ) / .03 ) * Math.exp( -t / decay );
		}
	}
	return buffer;
}

export class SoundDemo {
	constructor( session ) {
		this.session = session;
		this.mode = 'off';
		this.position = new Vector3();
		this.forward = new Vector3();
		this.right = new Vector3();
		this.offset = new Vector3();
		this.onHide = () => this.set( 'off' );
		globalThis.addEventListener?.( 'pagehide', this.onHide );
	}

	set( mode ) {
		this.stopBell();
		this.centerVoice( null );
		this.mode = modes.has( mode ) ? mode : 'off';
		this.joined = this.session.connected;
		if ( this.mode === 'fixed' ) {
			const { camera } = this.session.app;
			this.position.copy( camera.position ).addScaledVector( camera.getWorldDirection( this.forward ), 5 );
		}
		this.update( 0 );
	}

	startBell( audio ) {
		const ctx = audio.ctx;
		this.buffer ??= bell( ctx );
		const source = ctx.createBufferSource(), gain = ctx.createGain();
		source.buffer = this.buffer;
		source.loop = true;
		gain.connect( audio.master );
		// Match the voice falloff, with an omnidirectional source.
		const pan = this.mode === 'center' ? null : audio._panner( gain, 3, .46 );
		if ( pan ) {
			pan.distanceModel = 'exponential';
			pan.maxDistance = 80;
		}
		source.connect( pan || gain );
		const start = ctx.currentTime;
		this.playing = { source, gain, pan, start };
		source.start( start );
	}

	stopBell() {
		if ( ! this.playing ) return;
		const { source, gain, pan } = this.playing;
		this.playing = null;
		// Cut even a ringing strike without a click or residual scheduled chimes.
		const now = this.session.app.audio.ctx.currentTime;
		gain.gain.setValueAtTime( 1, now );
		gain.gain.linearRampToValueAtTime( 0, now + .008 );
		source.onended = () => {
			source.disconnect();
			pan?.disconnect();
			gain.disconnect();
		};
		source.stop( now + .009 );
	}

	// Bypass only the receiving panner. The existing receiver, activity meter,
	// gain gate, master mute and limiter stay in circuit. Never touch the sender.
	centerVoice( graph ) {
		if ( this.centered?.graph === graph ) return;
		if ( this.centered ) {
			const { graph: previous, mono } = this.centered;
			// Voice.detach() already disconnected the old graph on a peer change.
			if ( previous === this.session.voice.graph ) {
				previous.meter.disconnect( mono );
				previous.meter.connect( previous.pan );
			}
			mono.disconnect();
			this.centered = null;
		}
		if ( graph ) {
			const mono = this.session.app.audio.ctx.createGain();
			mono.channelCount = 1;
			mono.channelCountMode = 'explicit';
			graph.meter.disconnect( graph.pan );
			graph.meter.connect( mono ).connect( graph.gain );
			this.centered = { graph, mono };
		}
	}

	update( dt ) {
		const { mode, session } = this;
		if ( mode === 'off' ) return;
		const { audio, camera } = session.app;
		if ( audio?.muted || audio?.volume === 0 || ( this.joined && ! session.connected ) ) return this.set( 'off' );
		if ( ! audio?.enabled ) return;
		this.joined = session.connected;
		camera.getWorldDirection( this.forward );
		this.right.set( 1, 0, 0 ).applyQuaternion( camera.quaternion );
		if ( mode === 'voice' || mode === 'voice-center' ) {
			this.centerVoice( mode === 'voice-center' ? session.voice.graph : null );
			if ( session.remote ) this.position.copy( session.remote );
			return;
		}
		if ( ! this.playing ) this.startBell( audio );
		const { pan, start } = this.playing;
		if ( ! pan ) return;
		const p = this.position;
		if ( mode !== 'fixed' ) {
			const angle = mode === 'orbit' ? ( audio.ctx.currentTime - start ) * turn / 10
				: mode === 'left' ? -turn / 4 : mode === 'right' ? turn / 4 : 0;
			const distance = mode === 'near' ? 2 : mode === 'far' ? 36 : 3;
			p.copy( camera.position ).addScaledVector( this.forward, Math.cos( angle ) * distance )
				.addScaledVector( this.right, Math.sin( angle ) * distance );
		}
		pan.positionX.value = p.x;
		pan.positionY.value = p.y;
		pan.positionZ.value = p.z;
	}

	info() {
		const { mode, session } = this;
		const { audio, camera } = session.app;
		if ( ! audio ) return 'Sound unavailable';
		if ( audio.muted || audio.volume === 0 ) return 'Sound muted';
		if ( mode === 'off' ) return 'Bell off';
		if ( ! audio.enabled ) return 'Waiting for sound';
		if ( mode === 'center' ) return 'Bell · centered';
		if ( mode === 'voice' || mode === 'voice-center' ) {
			if ( ! session.remote ) return 'Waiting for a friend';
			if ( ! session.remote.mic ) return 'Friend’s mic is off';
			if ( mode === 'voice-center' ) return 'Voice · centered';
		}
		const delta = this.offset.subVectors( this.position, camera.position );
		const angle = Math.round( Math.atan2( delta.dot( this.right ), delta.dot( this.forward ) ) * 360 / turn );
		const bearing = Math.abs( angle ) < 5 ? 'ahead' : Math.abs( angle ) > 175 ? 'behind'
			: Math.abs( angle ) + '° ' + ( angle < 0 ? 'left' : 'right' );
		return delta.length().toFixed( 1 ) + ' m · ' + bearing;
	}

	dispose() {
		this.set( 'off' );
		this.buffer = null;
		globalThis.removeEventListener?.( 'pagehide', this.onHide );
	}
}
