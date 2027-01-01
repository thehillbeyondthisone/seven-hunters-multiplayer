// Both keepers negotiate one bidirectional audio slot, even when neither has
// opened a microphone. Muting releases the device and preserves the slot.
export class Voice {

	constructor( app ) {

		this.app = app;
		this.track = this.pc = this.sender = this.remote = null;
		this.request = this.sink = this.graph = null;
		this.hold = 0;
		this.disposed = false;
		this.onHide = () => this.stop();
		globalThis.addEventListener?.( 'pagehide', this.onHide );

	}

	get micOn() { return this.track?.readyState === 'live'; }
	get pending() { return !! this.request; }
	get speaking() { return this.hold > 0; }
	get remoteActive() { return this.remote?.readyState === 'live' && ! this.remote.muted; }

	// Call on a user gesture. Listening never asks for microphone permission.
	unlock() {

		this.app.audio?.resume();
		this.sink?.play().catch( () => {} );

	}

	// Offerer: before createOffer. Answerer: after setting the remote offer,
	// so we reuse the offered transceiver instead of creating a second one.
	attach( pc ) {

		if ( this.pc === pc ) return;
		if ( this.pc ) this.detach();
		const offered = pc.getTransceivers().find( t => t.receiver.track.kind === 'audio' );
		const slot = offered || pc.addTransceiver( this.track || 'audio', { direction: 'sendrecv' } );
		slot.direction = 'sendrecv';
		this.pc = pc;
		this.sender = slot.sender;
		this.remote = slot.receiver.track;
		if ( offered && this.track ) this.sender.replaceTrack( this.track ).catch( () => {

			if ( this.pc === pc ) this.stop();

		} );

		// Keep the WebRTC stream pulled in Chromium. The muted element cannot
		// double the voice or bypass the game's spatial mix and master mute.
		const sink = this.sink = new Audio();
		sink.muted = true;
		sink.srcObject = new MediaStream( [ this.remote ] );
		sink.play().catch( () => {} );

	}

	async toggle() {

		if ( this.micOn || this.pending ) {

			this.stop();
			return false;

		}
		if ( this.disposed ) return false;
		const media = globalThis.navigator?.mediaDevices;
		if ( ! media?.getUserMedia ) throw new Error( 'Voice needs HTTPS or localhost and a browser with microphone support.' );
		this.unlock();
		const request = this.request = media.getUserMedia( {
			audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
			video: false,
		} );
		try {

			const stream = await request;
			const [ track ] = stream.getAudioTracks();
			// The permission prompt may outlive the room or a second press.
			if ( this.request !== request ) {

				track.stop();
				return false;

			}
			this.track = track;
			track.addEventListener( 'ended', () => { if ( this.track === track ) this.stop(); }, { once: true } );
			if ( this.sender ) await this.sender.replaceTrack( track );
			return this.track === track && this.micOn;

		} catch ( error ) {

			if ( this.request !== request ) return false;
			this.stop();
			throw error;

		} finally {

			if ( this.request === request ) this.request = null;

		}

	}

	stop() {

		this.request = null;
		this.track?.stop();
		this.track = null;
		if ( this.sender && this.pc.signalingState !== 'closed' ) this.sender.replaceTrack( null ).catch( () => {} );

	}

	_connect( audio ) {

		const ctx = audio.ctx;
		const source = ctx.createMediaStreamSource( this.sink.srcObject );
		const meter = ctx.createAnalyser();
		meter.fftSize = 1024;
		const pan = ctx.createPanner();
		pan.panningModel = 'HRTF';
		pan.distanceModel = 'exponential';
		pan.refDistance = 3;
		pan.rolloffFactor = .46;
		pan.maxDistance = 80; // allow conversation from opposite sides of the station
		pan.coneInnerAngle = 100;
		pan.coneOuterAngle = 260;
		pan.coneOuterGain = .7;
		const gain = ctx.createGain();
		gain.gain.value = 0;
		source.connect( meter ).connect( pan ).connect( gain ).connect( audio.master );
		this.graph = { source, meter, pan, gain, samples: new Float32Array( meter.fftSize ) };

	}

	update( dt, pose, acrossViews = false ) {

		const audio = this.app.audio;
		if ( ! this.remote || ! audio?.enabled ) return;
		if ( ! this.graph ) this._connect( audio );
		const { meter, samples, pan, gain } = this.graph;
		// The two aerial views are almost half a kilometre apart. Keep the
		// voice directional, but remove distance loss during the shared study.
		const rolloff = acrossViews ? 0 : .46;
		if ( pan.rolloffFactor !== rolloff ) pan.rolloffFactor = rolloff;
		const live = pose && this.remoteActive;
		audio._ramp( gain.gain, live ? 1 : 0, .035 );
		if ( ! live ) {

			this.hold = 0;
			return;

		}
		// SoundScape already moves the listener with the camera. Place the
		// mouth just below the eye and aim its gentle cone along local -Z.
		const { x, y, z, yaw, pitch } = pose;
		const c = Math.cos( pitch );
		audio._pos( pan, x, y - .11, z );
		audio._ramp( pan.orientationX, - Math.sin( yaw ) * c, .04 );
		audio._ramp( pan.orientationY, Math.sin( pitch ), .04 );
		audio._ramp( pan.orientationZ, - Math.cos( yaw ) * c, .04 );

		meter.getFloatTimeDomainData( samples );
		let energy = 0;
		for ( let i = 0; i < samples.length; i ++ ) energy += samples[ i ] ** 2;
		this.hold = energy > samples.length * .006 ** 2 ? .2 : Math.max( 0, this.hold - dt );

	}

	detach() {

		this.stop();
		if ( this.sink ) {

			this.sink.pause();
			this.sink.srcObject = null;
			this.sink = null;

		}
		if ( this.graph ) {

			const { source, meter, pan, gain } = this.graph;
			for ( const node of [ source, meter, pan, gain ] ) node.disconnect();
			this.graph = null;

		}
		this.hold = 0;
		this.pc = this.sender = this.remote = null;

	}

	dispose() {

		this.disposed = true;
		globalThis.removeEventListener?.( 'pagehide', this.onHide );
		this.detach();

	}

}
