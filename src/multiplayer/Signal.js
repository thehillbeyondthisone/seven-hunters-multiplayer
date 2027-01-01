// Introductions only. The random invitation is kept in the fragment. Relays
// see a derived topic and short-lived sealed offers, never game data or audio.
const brokers = [ 'wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt' ];
const hex = bytes => Array.from( bytes, x => x.toString( 16 ).padStart( 2, '0' ) ).join( '' );
export const newKey = () => hex( crypto.getRandomValues( new Uint8Array( 32 ) ) );
export const invitation = hash => /^#crew=([a-f0-9]{64})$/.exec( hash )?.[ 1 ] || null;

export class Signal {

	constructor( receive ) {
		this.receive = receive;
		this.clients = [];
	}

	async open( secret, host, ready ) {
		const raw = Uint8Array.from( secret.match( /../g ), pair => parseInt( pair, 16 ) );
		this.key = await crypto.subtle.importKey( 'raw', raw, 'AES-GCM', false, [ 'encrypt', 'decrypt' ] );
		const topic = 'seven-hunters/1/' + hex( new Uint8Array( await crypto.subtle.digest( 'SHA-256', raw ) ) );
		if ( this.closed ) return;
		this.out = topic + ( host ? '/guest' : '/host' );
		const inbox = topic + ( host ? '/host' : '/guest' );
		if ( globalThis.BroadcastChannel ) {
			this.local = new BroadcastChannel( topic );
			this.local.onmessage = e => { if ( e.data?.to === inbox ) this.read( e.data.payload ); };
			ready( false );
		}
		const { default: mqtt } = await import( 'mqtt' );
		if ( this.closed ) return;
		for ( const url of brokers ) {
			const client = mqtt.connect( url, { connectTimeout: 9000, reconnectPeriod: 8000, resubscribe: false } );
			this.clients.push( client );
			client.on( 'error', () => {} ); // The other relay may still be available.
			client.on( 'connect', () => client.subscribe( inbox, ( error, grants ) => {
				if ( ! error && grants?.[ 0 ]?.qos === 0 && ! this.closed ) ready( true );
			} ) );
			client.on( 'message', ( channel, payload ) => { if ( channel === inbox ) this.read( payload ); } );
		}
	}

	async send( message ) {
		if ( ! this.key || this.closed ) return;
		const iv = crypto.getRandomValues( new Uint8Array( 12 ) );
		const data = new TextEncoder().encode( JSON.stringify( message ) );
		const cipher = await crypto.subtle.encrypt( { name: 'AES-GCM', iv }, this.key, data );
		if ( this.closed ) return;
		const payload = new Uint8Array( 12 + cipher.byteLength );
		payload.set( iv );
		payload.set( new Uint8Array( cipher ), 12 );
		this.local?.postMessage( { to: this.out, payload } );
		for ( const client of this.clients ) if ( client.connected ) client.publish( this.out, payload );
	}

	async read( bytes ) {
		if ( this.closed || ! ( bytes instanceof Uint8Array ) || bytes.length < 29 || bytes.length > 32768 ) return;
		let data;
		try {
			const plain = await crypto.subtle.decrypt( { name: 'AES-GCM', iv: bytes.subarray( 0, 12 ) }, this.key, bytes.subarray( 12 ) );
			data = JSON.parse( new TextDecoder().decode( plain ) );
		} catch { return; }
		if ( ! this.closed && data ) this.receive( data );
	}

	close() {
		this.closed = true;
		this.local?.close();
		for ( const client of this.clients ) client.end( true );
		this.clients.length = 0;
		this.key = null;
	}

}
