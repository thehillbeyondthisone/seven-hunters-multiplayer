import { Group, Mesh, Vector3 } from '../../engine/index.js';
import { Material } from '../../engine/render/Material.js';
import { lin } from '../../world/Props.js';
import { Builder } from '../../world/village/GeoBuilder.js';

// A surveyor's tripod carrying a brass meridian circle and a ribbed harbour
// lamp. All dimensions are metres. Each finish shares one opaque draw.
const PI = Math.PI, TAU = PI * 2, EYE = 1.43;
const finish = ( rgb, metal, rough, gold = 0, lens = 0 ) =>
	( { tint: lin( rgb ), data: [ metal, rough, gold, lens ] } );
const brass = finish( 0xe6b961, .78, .32 );
const bronze = finish( 0x986034, .7, .41 );
const enamel = finish( 0x174248, .34, .25 );
const black = finish( 0x0b1e29, .24, .34 );
const gilt = finish( 0xffda86, .68, .27, .42 );
const mark = finish( 0xffebac, .35, .34, 1.2 );
const glass = finish( 0x097976, .16, .14, 0, 1 );

function instrumentMaterial() {
	return new Material( {
		name: 'Meridian lantern', underwaterLighting: 'lite',
		attributes: { tint: 'vec3f', vdata: 'vec4f' },
		varyings: { metal: 'vec4f', offset: 'vec3f' },
		uniforms: { light: [ 'f32', 1 ], amber: [ 'f32', 0 ] },
		vertex: /* wgsl */`
		v.color = vec4f( v.tint, 1.0 );
		o.metal = v.vdata;
		o.offset = ( v.model * vec4f( v.position - vec3f( 0, ${ EYE }, 0 ), 0.0 ) ).xyz;
		`,
		surface: /* wgsl */`
		let finish = in.vs.metal;
		let pos = in.vs.offset;
		// Fine turning marks fade as soon as they fall below a pixel.
		let groove = in.uv.x * 1900.0 + sin( in.uv.y * 58.0 );
		let brush = sin( groove ) * ( 1.0 - smoothstep( .5, 3.0, fwidth( groove ) ) );
		s.metalness = finish.x;
		s.roughness = finish.y + brush * finish.x * .085;
		s.albedo *= 1.0 + brush * .075;
		let outputScale = mix( 1.0, .095, frame.night ) * mat.light;
		let gold = vec3f( 1.0, .56, .15 );
		s.emissive = gold * finish.z * outputScale;
		if ( finish.w > .5 ) {
			// Layered prismatic belts, a bright centre and deep sea-green edges.
			let radial = normalize( vec3f( pos.x, .0001, pos.z ) );
			let focus = pow( max( .0, dot( radial, in.V ) ), 4.0 );
			let core = exp( -pos.y * pos.y * 190.0 ) * focus;
			let facet = .45 + .55 * abs( dot( in.N, in.V ) );
			let glow = mix( vec3f( .008, 1.0, .825 ), gold, mat.amber );
			let distanceGain = 1.0 + 4.0 * smoothstep( 12.0, 110.0, length( frame.cameraPos - in.P ) );
			s.emissive = ( glow * ( .42 + .7 * focus + 2.4 * core ) + vec3f( .41 * core ) )
				* facet * outputScale * distanceGain;
		}
		`,
	} );
}

// Three enamel number plates, one above each gap between the splayed legs.
function plate( b, index ) {
	b.cyl( 'body', 0, 0, .175, .136, .14, .036, { ...bronze, rx: PI / 2, segs: 24 } );
	b.cyl( 'body', 0, 0, .21, .126, .13, .009, { ...black, rx: PI / 2, segs: 24 } );
	b.torus( 'body', 0, 0, .217, .13, .009, { ...brass, rx: PI / 2, tubular: 28 } );
	b.torus( 'body', 0, 0, .22, .106, .003, { ...gilt, rx: PI / 2, radial: 4, tubular: 24 } );
	const number = [ 'I', 'II', 'III', 'IV', 'V', 'VI' ][ index ];
	const widths = [ ...number ].map( letter => letter === 'I' ? .044 : .088 );
	let x = -widths.reduce( ( a, v ) => a + v, 0 ) / 2;
	for ( const [ i, letter ] of [ ...number ].entries() ) {
		const mid = x + widths[ i ] / 2;
		if ( letter === 'I' ) b.box( 'body', mid, 0, .224, .015, .108, .009, mark );
		else for ( const side of [ -1, 1 ] )
			b.beam( 'body', [ mid, -.053, .224 ], [ mid + side * .032, .053, .224 ], .009, .014, mark );
		x += widths[ i ];
	}
	for ( const side of [ -1, 1 ] ) {
		b.box( 'body', 0, .054 * side, .224, x * 2, .008, .009, gilt );
		b.box( 'body', 0, .085 * side, .223, .015, .015, .008, { ...gilt, rz: PI / 4 } );
	}
}

function pedestal( b, site, terrain, yaw, detailed ) {
	for ( let i = 0; i < 3; i ++ ) {
		const angle = i * TAU / 3;
		b.pushAt( 0, 0, 0, angle + PI );
		const x = site.x - .425 * Math.sin( angle + yaw ), z = site.z - .425 * Math.cos( angle + yaw );
		const y = Math.min( .35, Math.max( -.65, terrain.heightAt( x, z ) - site.y ) );
		const heel = [ 0, y + .045, .425 ], hinge = [ 0, .827, .139 ];
		b.beam( 'body', heel, hinge, .081, .062, enamel );
		b.cyl( 'body', 0, y - .045, .425, .052, .065, .084, black );
		b.cyl( 'body', 0, y + .036, .425, .039, .054, .052, brass );
		if ( detailed ) {
			for ( const side of [ -1, 1 ] ) {
				b.rod( 'body', [ side * .037, y + .062, .439 ], [ side * .037, .806, .172 ], .007, .011, brass );
			}
			b.rod( 'body', [ 0, .45, 0 ], [ 0, y * .63 + .33, .32 ], .012, .015, bronze );
			b.cyl( 'body', 0, y + .04, .425, .054, .054, .009, gilt );
			b.pushAt( 0, .856, 0, PI );
			plate( b, site.index );
			b.pop();
		}
		b.pop();
	}
	b.lathe( 'body', 0, 0, 0, [ [ 0, .27 ], [ .053, .37 ], [ .038, .4 ], [ .038, .64 ], [ .173, .764 ],
		[ .19, .77 ], [ .19, .944 ], [ .151, 1.006 ], [ .07, 1.043 ], [ .07, 1.11 ], [ 0, 1.117 ] ], { ...enamel, segs: detailed ? 24 : 10 } );
	for ( const y of [ .765, .943 ] ) b.cyl( 'body', 0, y, 0, .195, .195, .024, { ...brass, segs: 20 } );
	if ( detailed ) {
		b.cyl( 'body', 0, .416, 0, .06, .06, .055, brass );
		b.cyl( 'body', 0, .27, 0, .057, .007, .103, bronze );
		b.torus( 'body', 0, .687, 0, .097, .01, brass );
		b.torus( 'body', 0, 1.006, 0, .145, .009, gilt );
	}
}

// A two-tone faceted compass point, dark on the starboard bevel.
function needle( b, r, tip, width ) {
	const apex = new Vector3( 0, tip, .008 ), heel = new Vector3( 0, r - .025, .008 );
	for ( const side of [ -1, 1 ] ) {
		const edge = new Vector3( width * side, r, .008 );
		b.slab( 'body', [ heel, edge, apex ], .016, { ...( side < 0 ? gilt : bronze ), up: new Vector3( 0, 0, 1 ) } );
	}
}

function lantern( b, detailed ) {
	b.torus( 'body', 0, 0, 0, .397, .024, { ...brass, rx: PI / 2, tubular: detailed ? 48 : 20 } );
	if ( detailed ) {
		b.torus( 'body', 0, 0, 0, .361, .009, { ...gilt, rx: PI / 2, tubular: 40 } );
		for ( let i = 0; i < 40; i ++ ) {
			b.pushAt( 0, 0, 0, 0, 0, i * TAU / 40 );
			if ( i % 5 ) b.box( 'body', 0, .392, 0, .007, .025, .05, bronze );
			else {
				const major = i % 10 === 0;
				needle( b, .39, major ? .499 : .452, major ? .047 : .027 );
				b.box( 'body', 0, .39, 0, .035, .035, .06, { ...enamel, rz: PI / 4 } );
				b.box( 'body', 0, .39, 0, .016, .016, .063, { ...mark, rz: PI / 4 } );
			}
			b.pop();
		}
	}
	// A brass spindle passes through both gimbals.
	b.cyl( 'body', 0, -.372, 0, .024, .03, .775, bronze );
	for ( const side of [ -1, 1 ] ) {
		const y = side * .155;
		b.pushAt( 0, y, 0, 0, side < 0 ? PI : 0 );
		b.lathe( 'body', 0, 0, 0, [ [ 0, -.015 ], [ .17, -.015 ], [ .174, 0 ], [ .16, .026 ],
			[ .092, .047 ], [ .071, .079 ], [ .06, .084 ], [ 0, .084 ] ], { ...enamel, segs: detailed ? 24 : 10 } );
		b.cyl( 'body', 0, -.018, 0, .174, .173, .018, { ...brass, segs: detailed ? 24 : 10, capBot: true } );
		if ( detailed ) {
			b.torus( 'body', 0, .026, 0, .158, .007, gilt );
			b.cyl( 'body', 0, .079, 0, .065, .076, .019, brass );
			for ( let i = 0; i < 6; i ++ ) {
				b.pushAt( 0, 0, 0, i * TAU / 6 );
				b.rod( 'body', [ 0, .029, .12 ], [ 0, .04, .12 ], .011, .01, brass );
				b.pop();
			}
		}
		b.pop();
	}
	const profile = [];
	const belts = detailed ? 7 : 1;
	for ( let i = 0; i < belts; i ++ ) {
		const y = -.14 + .28 * i / belts;
		profile.push( [ .134, y ], [ detailed ? .151 : .182, y + .14 / belts ] );
	}
	profile.push( [ .134, .14 ] );
	b.lathe( 'body', 0, 0, 0, profile, { ...glass, segs: detailed ? 24 : 10 } );
	if ( detailed ) for ( let i = 0; i < 4; i ++ ) {
		b.pushAt( 0, 0, 0, PI / 4 + i * PI / 2 );
		b.cyl( 'body', 0, -.148, .165, .009, .009, .296, brass );
		b.pop();
	}
}

function innerRing() {
	const b = new Builder();
	b.torus( 'body', 0, 0, 0, .302, .015, { ...bronze, rx: PI / 2, tubular: 32 } );
	b.torus( 'body', 0, 0, 0, .303, .005, { ...gilt, rx: PI / 2, tubular: 32, radial: 4, sy: 3.4 } );
	for ( const side of [ -1, 1 ] ) {
		b.cyl( 'body', 0, .303 * side - .028, 0, .041, .041, .056, { ...brass, capBot: true } );
		b.box( 'body', .301 * side, 0, 0, .055, .055, .04, { ...brass, rz: PI / 4 } );
		b.box( 'body', .301 * side, 0, 0, .031, .031, .047, { ...mark, rz: PI / 4 } );
	}
	return b.batches.body.build();
}

function instrument( site, terrain, yaw, detailed ) {
	const b = new Builder();
	pedestal( b, site, terrain, yaw, detailed );
	b.pushAt( 0, EYE, 0 );
	lantern( b, detailed );
	return b.batches.body.build();
}

export class TrailBeacons {
	constructor( session, sites ) {
		const { scene, terrainData, camera } = session.app;
		this.camera = camera;
		this.ring = innerRing();
		this.group = new Group();
		this.group.name = 'Meridian lanterns';
		this.lamps = sites.map( site => {
			const yaw = site.yaw ?? ( site.x < -50 ? PI / 2 : 0 );
			const near = instrument( site, terrainData, yaw, true );
			const far = instrument( site, terrainData, yaw, false );
			const mat = instrumentMaterial();
			const body = new Mesh( near, mat ), ring = new Mesh( this.ring, mat );
			body.name = 'Trail beacon · ' + site.key;
			body.position.set( site.x, site.y, site.z );
			body.rotation.y = yaw;
			body.castShadow = body.receiveShadow = ring.receiveShadow = true;
			ring.position.y = EYE;
			body.add( ring );
			this.group.add( body );
			return { body, ring, mat, near, far, site, phase: site.index * 1.17 };
		} );
		scene.add( this.group );
		this.update( 0, null );
	}

	update( dt, activeKey, visited ) {
		for ( const lamp of this.lamps ) {
			const { body, ring, mat, near, far, site } = lamp;
			const distance = this.camera.position.distanceTo( body.position );
			const close = distance < ( ring.visible ? 32 : 28 );
			body.geometry = close ? near : far;
			ring.visible = close;
			const active = activeKey === site.key;
			const found = ! active && visited?.has( site.key );
			lamp.phase += dt * ( active ? 1.15 : .62 );
			ring.rotation.y = .92 + .38 * Math.sin( lamp.phase );
			mat.set( 'light', ( active ? 1.7 : found ? .69 : 1 ) * ( 1 + .12 * Math.sin( 2 * lamp.phase ) ) );
			mat.set( 'amber', found ? .93 : 0 );
		}
	}

	dispose() {
		this.group.removeFromParent();
		for ( const { body, ring, mat, near, far } of this.lamps ) {
			near.dispose();
			far.dispose();
			body.dispose();
			ring.dispose();
			mat.dispose();
			mat.uniformBlock.buffer?.destroy();
		}
		this.ring.dispose();
	}
}
