import { SPRAY } from '../fx/Spray.js';
import { SURGE_DURATION, HZ, SECOND } from './SurgeTime.js';
export { SURGE_DURATION };

// Both keepers advance the same island solver in whole ticks, independently
// of render rate. The host sends timing information, never the field itself.
const THIRD = 37 * HZ, CHECKPOINT = 15;
const label = t => t < 7 ? 'West · drawdown' : t < 18 ? 'First crest · 34 m'
	: t < 37 ? 'Main crest · 160 m' : t < 51 ? 'Final crest · 96 m' : 'Backwash';

// Add the incoming pulse to the moving water. ShallowSea.seedTsunami normally
// starts a fresh event, which would drain the previous flood in a single frame.
function reinforce( sea, landing, height, width, angle ) {
	const { stage, dir } = landing, c = Math.cos( angle ), s = Math.sin( angle );
	const dx = dir[ 0 ] * c - dir[ 1 ] * s, dz = dir[ 0 ] * s + dir[ 1 ] * c;
	const f = sea.solver, h = f.h.slice(), mx = f.mx.slice(), mz = f.mz.slice(), time = f.time;
	f.seedTsunami( { x: stage.x + dx * 310, z: stage.z + dz * 310, nx: -dx, nz: -dz, amplitude: height, width } );
	for ( let i = 0; i < h.length; i ++ ) {
		const depth = Math.max( 0, h[ i ] + f.h[ i ] - f.rest[ i ] );
		// Add the simple-wave velocity disturbance, accounting for drawdown
		// where the returning current can be much shallower than at rest.
		const a = h[ i ] > .005 ? depth / h[ i ] : 0, b = f.h[ i ] > .005 ? depth / f.h[ i ] : 0;
		f.h[ i ] = depth;
		f.mx[ i ] = a * mx[ i ] + b * f.mx[ i ];
		f.mz[ i ] = a * mz[ i ] + b * f.mz[ i ];
	}
	f.time = time;
	f.pack();
	sea.tsunamiHeight = height;
}

// Bring the residual pools smoothly back to rest in the last ten seconds.
// Fade depth over the bed, so a flooded hill dries at its actual elevation.
function drain( f, ticksLeft ) {
	const k = ( ( ticksLeft - 1 ) / ticksLeft ) ** 2;
	for ( let i = 0; i < f.h.length; i ++ ) {
		f.h[ i ] = f.rest[ i ] + k * ( f.h[ i ] - f.rest[ i ] );
		f.mx[ i ] *= k;
		f.mz[ i ] *= k;
	}
}

export class Surge {
	constructor( app ) {
		this.app = app;
		this.available = !! app.extremeSea;
		this.duration = SURGE_DURATION;
		this.status = this.available ? 'Ready' : 'Unavailable';
		this.active = false;
		this.progress = 0;
		this.tour = false;
		this.history = [];
	}

	// Two reusable copies cover a late pause without replaying the whole event.
	// The solver resets its flux scratch buffers on every step. Only water depth,
	// momentum, time and the most recent pulse height need to be restored.
	save( sea ) {
		const f = this.solver, index = ( this.tick / CHECKPOINT ) % 2;
		const s = this.history[ index ] ??= {
			h: new Float64Array( f.h.length ), mx: new Float64Array( f.mx.length ), mz: new Float64Array( f.mz.length ),
		};
		s.tick = this.tick;
		s.time = f.time;
		s.height = sea.tsunamiHeight;
		s.h.set( f.h );
		s.mx.set( f.mx );
		s.mz.set( f.mz );
	}

	restore( sea, target ) {
		const interval = Math.floor( target / CHECKPOINT );
		const s = this.history[ interval % 2 ];
		if ( ! s || s.tick !== interval * CHECKPOINT ) return false;
		const f = this.solver;
		this.tick = s.tick;
		f.time = s.time;
		sea.tsunamiHeight = s.height;
		f.h.set( s.h );
		f.mx.set( s.mx );
		f.mz.set( s.mz );
		// At an exact checkpoint there will be no solver update to repack the field.
		if ( target === s.tick ) f.pack();
		return true;
	}

	update( dt, elapsed, tour = false, paused = false ) {
		const sea = this.app.extremeSea;
		if ( ! sea ) return;
		if ( tour !== this.tour ) {
			this.dispose();
			this.tour = tour;
		}
		if ( ! Number.isFinite( elapsed ) || elapsed < 0 || elapsed >= this.duration ) {
			this.dispose();
			this.progress = elapsed >= this.duration ? 1 : 0;
			sea.update( dt ); // Ordinary local extreme-sea controls remain available when idle.
			return;
		}
		const target = Math.floor( elapsed * HZ + 1e-7 );
		let restart = ! this.active || sea.solver !== this.solver;
		let restored = false;
		if ( ! restart && target < this.tick ) {
			// The sandbox tolerates a little clock jitter. A frozen exhibit must
			// converge to the exact selected tick on both machines.
			if ( tour ) restored = this.restore( sea, target );
			restart = tour ? ! restored : target < this.tick - HZ / 2;
		}
		if ( restart ) {
			if ( ! this.active ) this.oldHeight = sea.tsunamiHeight;
			this.landing = this.app.terrainData.landing( 'west' );
			sea.launch( 'tsunami', { height: 34 } );
			this.solver = sea.solver;
			this.tick = 0;
			this.nextSound = 0;
			this.active = true;
			this.history.length = 0;
			if ( tour ) this.save( sea );
		}
		const f = this.solver, start = this.tick;
		// A late join or a backgrounded tab can be many seconds behind. Cap the
		// replay work each frame and upload only its final field to the GPU.
		const limit = Math.min( target, start + 6 );
		while ( this.tick < limit ) {
			const left = this.duration * HZ - this.tick;
			if ( left <= 10 * HZ ) drain( f, left );
			f.update( 1 / HZ );
			this.tick ++;
			if ( this.tick === SECOND ) reinforce( sea, this.landing, 160, 205, .12 );
			if ( this.tick === THIRD ) reinforce( sea, this.landing, 96, 138, -.21 );
			if ( tour && this.tick % CHECKPOINT === 0 ) this.save( sea );
		}
		sea.age = this.tick / HZ;
		const syncing = target - this.tick > ( paused ? 0 : 3 );
		this.status = syncing ? 'Syncing waves' : label( sea.age );
		this.progress = elapsed / this.duration;
		if ( this.tick === start && ! restart && ! restored ) return;
		if ( this.tick > start || restored ) sea.data.write( f.field );
		if ( ! syncing && ! paused && ! restored ) this.breakers( f, sea.age );
	}

	// Locate the strongest nearby moving front in the *current* flood. Weight
	// shallow, fast water heavily. Height alone would leave spray on dry rock.
	breakers( f, age ) {
		const { spray, audio, camera } = this.app;
		if ( ! spray && ! audio?.enabled ) return;
		const eye = camera.position;
		let best = 0, front;
		for ( let iz = 2; iz < f.res - 2; iz += 2 ) for ( let ix = 2; ix < f.res - 2; ix += 2 ) {
			const j = 4 * ( iz * f.res + ix ), depth = f.field[ j + 3 ], y = f.field[ j ] + f.level;
			if ( depth < .5 || y < 1 ) continue;
			const u = f.field[ j + 1 ], v = f.field[ j + 2 ], speed2 = u * u + v * v;
			if ( speed2 < 4 ) continue;
			const x = f.min + ( ix + .5 ) * f.dx, z = f.min + ( iz + .5 ) * f.dx;
			const d2 = ( x - eye.x ) ** 2 + ( z - eye.z ) ** 2 + ( y - eye.y ) ** 2;
			const score = speed2 / ( 14 + depth ) / ( 9000 + d2 );
			if ( score <= best ) continue;
			best = score;
			front = { x, y, z, u, v, speed: Math.sqrt( speed2 ), distance: Math.sqrt( d2 ) };
		}
		if ( ! front ) return;
		const { x, y, z, u, v, speed, distance } = front;
		const power = Math.min( 1, speed / 26 );
		if ( audio?.enabled && age >= this.nextSound ) {
			const offshore = u * this.landing.dir[ 0 ] + v * this.landing.dir[ 1 ] > 0;
			audio._shotAt( offshore ? 'surf_backwash' : 'surf_crash', 'surge', x, y, z,
				-26 + 10 * power, .84 - .35 * power, audio.ctx.currentTime + Math.min( 1, distance / 343 ), 100, .7 );
			this.nextSound = age + 3.4 - 1.6 * power;
		}
		if ( ! spray || speed < 6 || distance > 320 ) return;
		const dx = v / speed * 11, dz = -u / speed * 11;
		const from = { x: x - dx, y: y + 1, z: z - dz }, to = { x: x + dx, y: y + 1, z: z + dz };
		const velocity = { x: u * .5, y: 7 + power * 17, z: v * .5 };
		spray.emit( from, velocity, Math.ceil( 42 * power ), .65, SPRAY.SPRAY, { to, spread: 5, jitter: 1, life: 3 } );
		spray.emit( from, velocity, Math.ceil( 14 * power ), 1.4, SPRAY.MIST, { to, spread: 3, jitter: 1.5, life: 4 } );
	}

	dispose() {
		if ( ! this.active ) return;
		const sea = this.app.extremeSea;
		if ( sea.solver === this.solver ) sea.reset();
		sea.tsunamiHeight = this.oldHeight;
		this.history.length = 0;
		this.solver = null;
		this.active = false;
		this.status = 'Ready';
		this.progress = 0;
	}
}
