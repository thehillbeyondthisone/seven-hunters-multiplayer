import { Signal } from './Signal.js';

// Gather a complete description so a retried invite works even when one of
// the introductions gets lost. Neither player needs a signalling service
// again after the direct channels open.
async function describe( pc, description ) {
	await pc.setLocalDescription( description );
	if ( pc.iceGatheringState !== 'complete' ) await new Promise( resolve => {
		const finish = () => {
			clearTimeout( timer );
			pc.removeEventListener( 'icegatheringstatechange', check );
			resolve();
		};
		const check = () => { if ( pc.iceGatheringState === 'complete' ) finish(); };
		const timer = setTimeout( finish, 4000 );
		pc.addEventListener( 'icegatheringstatechange', check );
	} );
	return pc.localDescription?.sdp;
}

export class Link {
	constructor( session, host ) {
		this.session = session;
		this.host = host;
		this.id = crypto.randomUUID();
		this.signal = new Signal( msg => this.receive( msg ).catch( () => this.close( 'Could not negotiate the call. Try a fresh invitation.' ) ) );
	}

	async start( key ) {
		try {
			this.timeout = setTimeout( () => this.close( this.host ? 'Invite expired. Create another to play together.' : 'No answer. Check the host is waiting with this invitation.' ), this.host ? 600000 : 45000 );
			this.offline = setTimeout( () => this.session.status( 'Invite service unreachable. Retrying…' ), 13000 );
			if ( ! this.host ) this.retry = setInterval( () => this.hello(), 3000 );
			await this.signal.open( key, this.host, online => {
				if ( online ) {
					clearTimeout( this.offline );
					if ( ! this.pc ) this.session.status( this.host ? 'Waiting for your friend' : 'Calling the host…' );
				}
				if ( ! this.host ) this.hello();
			} );
		} catch { this.close( 'Cannot open an invite here. Use a browser with WebRTC over HTTPS.' ); }
	}

	hello() {
		if ( ! this.remoteId ) this.signal.send( { type: 'hello', from: this.id } );
	}

	advertise() {
		if ( this.sdp ) this.signal.send( {
			type: this.host ? 'offer' : 'answer', from: this.id, to: this.remoteId, sdp: this.sdp,
		} );
	}

	async receive( msg ) {
		if ( this.closed || this.connected || typeof msg.from !== 'string' || msg.from.length !== 36 ) return;
		if ( this.remoteId && this.remoteId !== msg.from ) return;
		if ( this.host && msg.type === 'hello' ) {
			if ( this.pc ) return;
			const pc = this.prepare( msg.from );
			this.session.voice.attach( pc );
			this.sdp = await describe( pc, await pc.createOffer() );
		} else {
			if ( msg.to !== this.id || typeof msg.sdp !== 'string' ) return;
			if ( ! this.host && msg.type === 'offer' && ! this.pc ) {
				const pc = this.prepare( msg.from );
				await pc.setRemoteDescription( { type: 'offer', sdp: msg.sdp } );
				if ( this.closed ) return;
				this.session.voice.attach( pc );
				this.sdp = await describe( pc, await pc.createAnswer() );
			} else if ( this.host && msg.type === 'answer' && this.sdp && ! this.answered ) {
				this.answered = true;
				clearInterval( this.retry );
				await this.pc.setRemoteDescription( { type: 'answer', sdp: msg.sdp } );
				return;
			} else return;
		}
		if ( this.closed || this.connected ) return;
		this.advertise();
		this.retry = setInterval( () => this.advertise(), 3000 );
	}

	prepare( id ) {
		this.remoteId = id;
		this.session.status( 'Connecting the two keepers…' );
		this.stopTimers();
		this.timeout = setTimeout( () => this.close( 'Direct connection failed. Try another network or a new invite.' ), 35000 );
		const pc = this.pc = new RTCPeerConnection( {
			iceServers: [ { urls: [ 'stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478' ] } ],
		} );
		pc.onconnectionstatechange = () => {
			clearTimeout( this.lost );
			if ( pc.connectionState === 'disconnected' ) this.lost = setTimeout( () => this.close( 'Connection lost' ), 9000 );
			if ( [ 'closed', 'failed' ].includes( pc.connectionState ) ) this.close( 'Connection lost. Try a new invitation.' );
		};
		// A reliable channel for world changes and an independent, disposable
		// one for movement. A dropped step should never delay a new position.
		this.world = pc.createDataChannel( 'world', { negotiated: true, id: 0 } );
		this.walk = pc.createDataChannel( 'walk', { negotiated: true, id: 2, ordered: false, maxRetransmits: 0 } );
		this.world.onopen = () => {
			if ( this.closed ) return;
			this.connected = true;
			this.stopTimers();
			this.signal.close();
			this.session.joined();
		};
		this.world.onclose = () => this.close( 'Your friend left the island' );
		for ( const channel of [ this.world, this.walk ] ) channel.onmessage = e => {
			if ( this.closed || typeof e.data !== 'string' || e.data.length > 4096 ) return;
			let msg;
			try { msg = JSON.parse( e.data ); } catch { return; }
			if ( msg ) this.session.receive( msg, channel === this.walk );
		};
		return pc;
	}

	send( message, movement = false ) {
		const channel = movement ? this.walk : this.world;
		if ( channel?.readyState !== 'open' || channel.bufferedAmount > 16384 ) return;
		channel.send( JSON.stringify( message ) );
	}

	stopTimers() {
		clearInterval( this.retry );
		clearTimeout( this.timeout );
		clearTimeout( this.offline );
	}

	close( reason = 'Playing solo' ) {
		if ( this.closed ) return;
		this.closed = true;
		this.connected = false;
		this.stopTimers();
		clearTimeout( this.lost );
		this.signal.close();
		this.session.voice.detach();
		this.pc?.close();
		this.session.left( reason );
	}
}
