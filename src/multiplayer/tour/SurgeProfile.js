import { G } from '../../core/Globals.js';

// The transect runs from the open Atlantic through the west stage, on the
// same bearing as the first pulse. Distances increase towards the station.
const span = 360, step = 10;

export function sampleProfile( app ) {
	const { terrainData: terrain, extremeSea: sea } = app;
	const { stage, dir } = terrain.landing( 'west' );
	const length = Math.hypot( ...dir ), dx = -dir[ 0 ] / length, dz = -dir[ 1 ] / length;
	const solver = sea?.solver, level = solver?.level ?? G.seaLevel.value;
	const size = solver?.size ?? sea?.size ?? 0, res = solver?.res ?? sea?.res ?? 0;
	const cell = solver?.dx ?? ( res ? size / res : 1 ), min = solver?.min ?? -size / 2;
	const points = [];
	let low = Infinity, high = -Infinity;
	for ( let d = -span; d <= span; d += step ) {
		let x = stage.x + dx * d, z = stage.z + dz * d;
		const ix = Math.floor( ( x - min ) / cell ), iz = Math.floor( ( z - min ) / cell );
		const inside = ix >= 0 && iz >= 0 && ix < res && iz < res;
		const i = iz * res + ix;
		// Use the solver's cell centres at rest too, so launching a wave
		// cannot move the seabed. Compact renderers use the terrain directly.
		if ( inside ) {
			x = min + ( ix + .5 ) * cell;
			z = min + ( iz + .5 ) * cell;
		}
		const bed = ( solver && inside ? solver.bed[ i ] : terrain.heightAt( x, z ) ) - level;
		const field = inside && solver?.field, j = i * 4;
		const wet = field ? field[ j + 3 ] > .005 : bed < 0;
		const water = wet ? ( field ? field[ j ] : 0 ) : null;
		const flow = wet && field ? dx * field[ j + 1 ] + dz * field[ j + 2 ] : 0;
		if ( wet ) { low = Math.min( low, water ); high = Math.max( high, water ); }
		points.push( { d, bed, water, flow } );
	}
	return { points, landing: points[ span / step ], low: Number.isFinite( low ) ? low : null, high: Number.isFinite( high ) ? high : null };
}

const height = n => n === null ? 'Dry' : ( n < -.05 ? '−' : '' ) + Math.abs( n ).toFixed( 1 ) + ' m';

export class SurgeProfile {
	constructor( session, canvas ) {
		this.app = session.app;
		this.canvas = canvas;
		this.ctx = canvas.getContext( '2d' );
	}

	draw() {
		const { canvas, ctx: c } = this;
		const w = canvas.clientWidth, h = canvas.clientHeight;
		if ( ! w || ! h || ! c ) return;
		if ( canvas.width !== 2 * w || canvas.height !== 2 * h ) {
			canvas.width = 2 * w;
			canvas.height = 2 * h;
		}
		const { points, landing, low, high } = sampleProfile( this.app );
		const left = 32, right = w - 8, top = 23, bottom = h - 19;
		const ceiling = Math.max( 160, Math.ceil( high / 40 ) * 40 );
		const x = p => left + ( p.d + span ) / ( 2 * span ) * ( right - left );
		const y = n => bottom - ( n + 45 ) / ( ceiling + 45 ) * ( bottom - top );
		const mid = x( landing ), mint = '#99f4db', gold = '#ffcf89', ink = '#c2d9d4';
		c.setTransform( 2, 0, 0, 2, 0, 0 );
		c.fillStyle = '#0d2b31';
		c.fillRect( 0, 0, w, h );
		c.lineJoin = c.lineCap = 'round';
		const stroke = ( color, width ) => {
			c.strokeStyle = color;
			c.lineWidth = width;
			c.stroke();
		};
		const line = ( x0, y0, x1, y1, color, width = .75 ) => {
			c.beginPath(); c.moveTo( x0, y0 ); c.lineTo( x1, y1 ); stroke( color, width );
		};
		const label = ( text, px, py, align, color, size = 10 ) => {
			c.font = '600 ' + size + 'px system-ui, sans-serif';
			c.fillStyle = color; c.textAlign = align; c.textBaseline = 'middle';
			c.fillText( text, px, py );
		};
		for ( const level of [ 0, ceiling / 2, ceiling ] ) {
			line( left, y( level ), right, y( level ), '#416167' );
			label( level + ' m', left - 4, y( level ), 'right', ink, 8 );
		}
		for ( const p of points ) if ( p.d % 90 === 0 ) line( x( p ), top, x( p ), bottom, '#25464b' );

		// Separate wet stretches keep exposed rock visible during drawdown.
		const sea = c.createLinearGradient( 0, top, 0, bottom );
		sea.addColorStop( 0, '#68daba' ); sea.addColorStop( 1, '#167976' );
		for ( let i = 0; i < points.length; i ++ ) {
			if ( points[ i ].water === null ) continue;
			const start = i;
			c.beginPath(); c.moveTo( x( points[ i ] ), y( points[ i ].water ) );
			while ( i + 1 < points.length && points[ i + 1 ].water !== null ) {
				const p = points[ ++i ];
				c.lineTo( x( p ), y( p.water ) );
			}
			stroke( mint, 2.25 );
			for ( let j = i; j >= start; j -- ) c.lineTo( x( points[ j ] ), y( points[ j ].bed ) );
			c.fillStyle = sea;
			c.fill();
		}
		c.beginPath();
		for ( const p of points ) c.lineTo( x( p ), y( p.bed ) );
		stroke( gold, 1.8 );
		c.lineTo( right, bottom ); c.lineTo( left, bottom );
		c.fillStyle = '#785535'; c.fill();
		c.setLineDash( [ 2, 3 ] );
		line( left, y( 0 ), right, y( 0 ), '#defff78c' );
		c.setLineDash( [] );
		// Arrows follow the current projected onto the transect. The water
		// can run in the opposite direction to a travelling crest.
		for ( const p of points ) {
			if ( p.d % 90 !== 0 || Math.abs( p.flow ) < 1 || Math.abs( p.d ) === span || ! p.d ) continue;
			const thickness = y( p.bed ) - y( p.water );
			if ( thickness < 9 ) continue;
			const px = x( p ), py = y( p.water ) + Math.min( 9, thickness / 2 ), sign = Math.sign( p.flow );
			line( px - sign * 5, py, px + sign * 5, py, '#edfff8', 1.2 );
			for ( const k of [ -1, 1 ] ) line( px + sign, py + k * 2.5, px + sign * 5, py, '#edfff8', 1.2 );
		}
		line( mid, top - 5, mid, bottom, gold, 1 );
		c.beginPath();
		c.arc( mid, y( landing.water ?? landing.bed ), 3.2, 0, Math.PI * 2 );
		c.fillStyle = landing.water === null ? gold : mint;
		c.fill(); stroke( '#0d2b31', 1.3 );
		label( 'Low ' + height( low ), 8, 10, 'left', mint );
		label( 'West Landing', mid, 10, 'center', gold );
		label( 'High ' + height( high ), right, 10, 'right', mint );
		label( '360 m offshore', 8, h - 9, 'left', ink, 9 );
		label( height( landing.water ), mid, h - 9, 'center', gold );
		label( '360 m inland', right, h - 9, 'right', ink, 9 );
	}
}
