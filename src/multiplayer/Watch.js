// The host owns changes to the island. Only one clock drives a surge, even
// when the browsers have different system times or enter at different frames.
export const weatherOptions = [ 'settled', 'fresh', 'gale', 'hurricane' ];
export const lightOptions = [ 12.4, 15.6, 22 ];

export class Watch {
	constructor( doors, apply, now = () => performance.now() / 1000 ) {
		this.doors = doors;
		this.apply = apply;
		this.now = now;
		this.weather = 'settled';
		this.light = 12.4;
		this.wave = null;
		this.offset = 0;
	}

	get hostTime() { return this.now() + this.offset; }
	get elapsed() { return this.wave === null ? null : this.hostTime - this.wave; }

	change( key, value ) {
		if ( key === 'wave' && typeof value === 'boolean' ) {
			if ( value && this.wave !== null ) return false;
			this.wave = value ? this.now() + .25 : null;
		} else if ( key === 'door' && this.doors.has( value ) ) {
			this.doors.set( value, ! this.doors.get( value ) );
		} else if ( key === 'weather' && weatherOptions.includes( value ) ) this.weather = value;
		else if ( key === 'light' && lightOptions.includes( value ) ) this.light = value;
		else return false;
		this.apply();
		return true;
	}

	snapshot() {
		return { type: 'island', now: this.now(), wave: this.wave, light: this.light, weather: this.weather, doors: [ ...this.doors.values() ] };
	}

	accept( state ) {
		const { now, wave, light, weather, doors } = state;
		if ( ! Number.isFinite( now ) || ! ( wave === null || ( Number.isFinite( wave ) && Math.abs( now - wave ) < 120 ) ) ||
			! lightOptions.includes( light ) || ! weatherOptions.includes( weather ) ||
			! Array.isArray( doors ) || doors.length !== this.doors.size || doors.some( d => typeof d !== 'boolean' ) ) return;
		if ( ! this.synced ) this.offset = now - this.now();
		this.light = light;
		this.weather = weather;
		this.wave = wave;
		let i = 0;
		for ( const name of this.doors.keys() ) this.doors.set( name, doors[ i ++ ] );
		this.apply();
	}

	sync( sent, hostTime ) {
		const now = this.now(), trip = now - sent;
		if ( ! Number.isFinite( sent ) || ! Number.isFinite( hostTime ) || trip < 0 || trip > 2 ) return;
		const offset = hostTime - now + trip / 2;
		if ( ! this.synced || Math.abs( this.offset - offset ) > .5 ) this.offset = offset;
		else this.offset += .2 * ( offset - this.offset );
		this.synced = true;
	}

	local() {
		if ( this.wave !== null ) this.wave -= this.offset;
		this.offset = 0;
		this.synced = false;
	}
}

export function validPose( pose ) {
	return Number.isSafeInteger( pose.seq ) && [ pose.x, pose.y, pose.z, pose.feetY, pose.yaw, pose.pitch ].every(
		v => Number.isFinite( v ) && Math.abs( v ) < 1e5 ) && Math.abs( pose.y - pose.feetY ) <= 5 &&
		[ 'walk', 'swim', 'fly' ].includes( pose.mode ) && typeof pose.mic === 'boolean';
}

export function follow( previous, target, dt ) {
	if ( ! target ) return null;
	if ( ! previous || Math.hypot( previous.x - target.x, previous.y - target.y, previous.z - target.z ) > 8 ) return { ...target };
	const k = 1 - Math.exp( -20 * dt );
	for ( const key of [ 'x', 'y', 'z', 'feetY', 'pitch' ] ) previous[ key ] += ( target[ key ] - previous[ key ] ) * k;
	const angle = target.yaw - previous.yaw;
	previous.yaw += Math.atan2( Math.sin( angle ), Math.cos( angle ) ) * k;
	previous.mic = target.mic;
	previous.mode = target.mode;
	return previous;
}
