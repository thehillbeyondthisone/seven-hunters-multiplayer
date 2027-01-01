import { Group, Mesh, Vector3 } from '../../engine/index.js';
import { Material } from '../../engine/render/Material.js';
import { parseGLB } from '../../world/debris/GLB.js';
import { lin } from '../../world/Props.js';
import { Builder, Part } from '../../world/village/GeoBuilder.js';

const PI = Math.PI, HALF = PI / 2, sides = [ -1, 1 ];
const hingeY = .565, hingeZ = -.377;
const finish = ( color, metal, rough, light = 0, grain = 0 ) =>
	( { tint: lin( color ), data: [ metal, rough, light, grain ] } );
const iron = finish( 0x253138, .68, .47 ), bronze = finish( 0x935b32, .75, .42 );
const brass = finish( 0xe4b361, .81, .33 ), gold = finish( 0xffda87, .72, .28, .22 );
const enamel = finish( 0x0c3339, .34, .24 ), liner = finish( 0x143437, .04, .92 );
const black = finish( 0x0a161b, .22, .51 ), glass = finish( 0x17ad93, .19, .15, -1.4 );
const steel = finish( 0x647880, .74, .36 ), inlay = finish( 0xffdda0, .61, .35, .78 );
const oak = i => finish( [ 0x88452b, 0x9f5632, 0x954928, 0x81432c ][ i % 4 ], .03, .66, 0, i + 1 );

// One opaque material for the case, hinged lid and prize. The village builder
// orients UVs along each stave, so its grain follows the curve of the lid.
function caseMaterial() {
	return new Material( {
		name: 'Keeper’s strongbox', underwaterLighting: 'lite',
		attributes: { tint: 'vec3f', vdata: 'vec4f' },
		varyings: { finish: 'vec4f' },
		uniforms: { ember: [ 'f32', 1 ], reveal: [ 'f32', 0 ] },
		vertex: 'v.color = vec4f( v.tint, 1.0 ); o.finish = v.vdata;',
		surface: /* wgsl */`
		let f = in.vs.finish;
		let uv = in.uv + vec2f( f.w * 1.713, f.w );
		let wear = perlin2( uv * 23.0 ) + .48 * perlin2( uv * 91.0 );
		let bend = perlin2( uv * vec2f( 3.3, 13.0 ) );
		let ring = uv.y * 260.0 + bend * 4.5;
		let fiber = ring * 4.7 + sin( ring * 1.3 ) * 2.0;
		let fine = sin( fiber ) * ( 1.0 - smoothstep( .45, 3., fwidth( fiber ) ) );
		s.metalness = f.x;
		s.roughness = clamp( f.y + .13 * wear, .12, 1.0 );
		if ( f.w > 0.0 ) {
			let grain = perlin2( vec2f( uv.x * 8.0, ring * .89 ) );
			s.albedo *= 1.0 + .38 * grain + .13 * fine + .17 * sin( ring ) + .17 * wear;
			s.roughness += grain * .12;
		} else {
			// Patchy salt tarnish on the metal bindings.
			let patina = smoothstep( .19, .63, wear ) * f.x;
			s.albedo = mix( s.albedo, vec3f( .048, .097, .082 ), patina * .65 );
			s.metalness *= 1.0 - .45 * patina;
			s.albedo *= 1.0 + .08 * fine + .10 * wear;
		}
		let jewel = mix( vec3f( .015, .92, .69 ), vec3f( 1., .51, .10 ), mat.reveal );
		let light = select( vec3f( 1., .55, .15 ), jewel, f.z < 0.0 );
		s.emissive = light * abs( f.z ) * mat.ember * mix( 1.0, .13, frame.night );
		`,
	} );
}

// Discs and applied reliefs face +Z in their own frame.
function disc( b, radius, z, depth, finish, segs = 32 ) {
	b.cyl( 'case', 0, 0, z, radius - .002, radius, depth, { ...finish, rx: HALF, segs } );
}

function bead( b, radius, z, thickness, finish, tubular = 32 ) {
	b.torus( 'case', 0, 0, z, radius, thickness, { ...finish, rx: HALF, tubular } );
}

function stud( b, x, y, z, r = .012 ) {
	b.cyl( 'case', x, y, z, r * .64, r, r * .55, { ...brass, rx: HALF } );
}

// Thirty-two compass divisions, with split, two-colour cardinal needles.
function rose( b, radius, lock ) {
	disc( b, radius, 0, .013, bronze );
	disc( b, radius - .01, .013, .007, enamel );
	bead( b, radius - .009, .018, .007, brass );
	bead( b, radius * .71, .021, .0025, gold );
	for ( let i = 0; i < 32; i ++ ) {
		b.pushAt( 0, 0, 0, 0, 0, i * PI / 16 );
		if ( i % 4 ) {
			b.box( 'case', 0, radius * .805, .021, .004, radius * ( i % 2 ? .07 : .13 ), .003, brass );
		} else {
			const major = i % 8 === 0;
			const tip = radius * ( major ? .94 : .64 ), width = radius * ( major ? .16 : .11 );
			for ( const side of sides ) {
				const tri = [ new Vector3( 0, .013, .028 ), new Vector3( side * width, .27 * radius, .028 ),
					new Vector3( 0, tip, .028 ) ];
				b.slab( 'case', tri, .008, { ...( side > 0 ? bronze : major ? inlay : brass ), up: new Vector3( 0, 0, 1 ) } );
			}
			b.box( 'case', 0, radius - .009, .03, .014, .014, .007, { ...glass, rz: PI / 4 } );
		}
		b.pop();
	}
	if ( lock ) {
		disc( b, .068, .027, .01, iron );
		bead( b, .062, .037, .005, gold, 24 );
		disc( b, .052, .037, .006, brass, 24 );
		b.cyl( 'case', 0, .011, .043, .016, .019, .003, { ...black, rx: HALF, segs: 16 } );
		const slot = [ [ -.007, .009 ], [ -.014, -.033 ], [ .014, -.033 ], [ .007, .009 ] ];
		b.slab( 'case', slot.map( ( [ x, y ] ) => new Vector3( x, y, .047 ) ), .004, { ...black, up: new Vector3( 0, 0, 1 ) } );
	} else {
		disc( b, .04, .028, .012, brass, 16 );
		disc( b, .031, .04, .009, glass, 8 );
	}
}

function endHandle( b ) {
	b.box( 'case', 0, .344, .751, .28, .079, .024, iron );
	for ( const s of sides ) {
		b.cyl( 'case', .098 * s, .34, .762, .033, .036, .03, { ...brass, rx: HALF, segs: 12 } );
		b.rod( 'case', [ .098 * s, .34, .788 ], [ .121 * s, .23, .814 ], .015, .014, iron );
		b.rod( 'case', [ .087 * s, .23, .814 ], [ .129 * s, .23, .814 ], .021, .017, brass );
	}
	b.rod( 'case', [ -.099, .23, .814 ], [ .099, .23, .814 ], .019, .019, iron );
}

function base() {
	const b = new Builder();
	b.box( 'case', 0, .117, 0, 1.51, .145, .735, iron );
	b.box( 'case', 0, .205, 0, 1.434, .064, .68, liner );
	for ( const sign of sides ) {
		b.pushAt( 0, 0, 0, sign > 0 ? 0 : PI );
		for ( let i = 0; i < 4; i ++ ) {
			const y = .169 + i * .102;
			b.box( 'case', 0, y, .344, 1.492, .099, .057, oak( i ) );
			b.box( 'case', .718, y, 0, .056, .099, .64, oak( i + 4 ) );
		}
		// Dark seams, lined cavity and brass lip.
		b.box( 'case', 0, .352, .316, 1.402, .35, .017, liner );
		b.box( 'case', .689, .352, 0, .018, .35, .635, liner );
		for ( const [ y, h, edge ] of [ [ .094, .079, iron ], [ .527, .066, iron ],
			[ .133, .013, brass ], [ .068, .014, brass ], [ .502, .011, gold ], [ .552, .014, brass ] ] ) {
			const d = edge === iron ? .377 : .382;
			b.box( 'case', 0, y, d - .037, 1.515, h, .074, edge );
			b.box( 'case', d + .342, y, 0, .074, h, .616, edge );
		}
		for ( const x of [ -.713, -.467, .467, .713 ] ) {
			const corner = Math.abs( x ) > .6;
			b.box( 'case', x, .318, .378, .09, .492, .022, corner ? brass : iron );
			for ( const s of sides ) b.box( 'case', x + .037 * s, .318, .39, .008, .482, .006, corner ? bronze : brass );
			for ( const y of [ .107, .202, .422, .528 ] ) stud( b, x, y, .39 );
			if ( corner ) {
				b.box( 'case', x, .07, .337, .126, .15, .131, bronze );
				b.box( 'case', x, .099, .337, .13, .066, .135, brass );
				stud( b, x, .104, .405, .015 );
				b.box( 'case', Math.sign( x ) * .752, .324, .33, .024, .474, .102, brass );
			}
		}
		b.pushAt( 0, 0, 0, HALF );
		endHandle( b );
		b.pop();
		b.pop();
		// Rear hinge barrels and the inlaid rails of the display tray.
		const x = sign * .467;
		b.rod( 'case', [ x - .081, hingeY, hingeZ ], [ x + .081, hingeY, hingeZ ], .026, .026, { ...brass, capBot: true, segs: 12 } );
		b.box( 'case', 0, .238, .26 * sign, 1.25, .005, .008, gold );
		b.box( 'case', .624 * sign, .238, 0, .008, .005, .521, gold );
		b.box( 'case', 0, .561, .309 * sign, 1.394, .005, .009, brass );
		b.box( 'case', .689 * sign, .561, 0, .009, .005, .617, brass );
	}
	b.box( 'case', 0, .354, .382, .208, .428, .023, iron );
	for ( const s of sides ) b.box( 'case', s * .096, .354, .396, .012, .416, .012, brass );
	b.pushAt( 0, .354, .394 );
	rose( b, .165, true );
	return b.batches.case.build();
}

function lid() {
	const b = new Builder();
	// Bake local coordinates about the hinge pin. The curved outer ribs
	// and the relief on the underside swing together in one draw.
	b.pushAt( 0, -hingeY, -hingeZ );
	b.box( 'case', 0, .594, 0, 1.5, .055, .741, iron );
	b.box( 'case', 0, .574, 0, 1.522, .016, .761, brass );
	const count = 11, step = 2.2 / count, center = .427, radius = .417;
	for ( let i = 0; i < count; i ++ ) {
		b.pushAt( 0, center, 0, 0, ( i - 5 ) * step );
		const span = r => 2 * r * Math.tan( step / 2 );
		b.box( 'case', 0, radius, 0, 1.478, .046, span( radius ), oak( i + 8 ) );
		for ( const s of sides ) {
			b.box( 'case', s * .723, .442, 0, .077, .028, span( .456 ), brass );
			b.box( 'case', s * .467, .442, 0, .09, .022, span( .453 ), iron );
			for ( const edge of sides ) b.box( 'case', s * .467 + edge * .037, .454, 0, .008, .007, span( .457 ), brass );
			if ( i % 2 === 0 ) {
				b.cyl( 'case', s * .467, .453, 0, .009, .014, .009, brass );
				b.cyl( 'case', s * .722, .456, 0, .008, .013, .008, bronze );
			}
		}
		b.pop();
	}
	for ( const s of sides ) {
		const profile = [];
		for ( let i = 0; i <= count; i ++ ) {
			const a = i * step - 1.1;
			profile.push( new Vector3( s * .748, center + radius * Math.cos( a ), radius * Math.sin( a ) ) );
		}
		b.slab( 'case', profile, .04, { ...oak( 9 ), up: new Vector3( s, 0, 0 ) } );
		b.box( 'case', 0, .605, .371 * s, 1.507, .053, .034, iron );
		b.box( 'case', 0, .634, .381 * s, 1.521, .014, .034, gold );
	}
	// Outer crown and lock tongue.
	b.box( 'case', 0, .62, .39, .196, .105, .026, bronze );
	b.box( 'case', 0, .62, .405, .158, .083, .012, brass );
	b.box( 'case', 0, .619, .413, .048, .048, .012, { ...enamel, rz: PI / 4 } );
	b.box( 'case', 0, .619, .421, .031, .031, .009, { ...glass, rz: PI / 4 } );
	for ( const s of sides ) stud( b, s * .059, .619, .412 );
	b.pushAt( 0, .837, 0, 0, -HALF );
	disc( b, .164, -.024, .056, iron );
	b.pushAt( 0, 0, .032 );
	rose( b, .164, false );
	b.pop();
	b.pop();
	// Deep green inner chart board, gilded fillets and a larger compass.
	b.pushAt( 0, .569, 0, 0, HALF );
	b.box( 'case', 0, 0, .004, 1.332, .593, .021, enamel );
	for ( const s of sides ) {
		b.box( 'case', 0, s * .289, .015, 1.287, .011, .012, gold );
		b.box( 'case', s * .643, 0, .015, .011, .584, .012, gold );
		b.box( 'case', 0, s * .266, .017, 1.232, .004, .005, bronze );
		b.box( 'case', s * .617, 0, .017, .004, .535, .005, bronze );
		b.box( 'case', s * .396, 0, .018, .324, .006, .005, gold );
		for ( const y of sides ) {
			b.beam( 'case', [ .56 * s, 0, .018 ], [ .26 * s, .066 * y, .018 ], .006, .006, brass );
			b.box( 'case', s * .57, .222 * y, .018, .038, .038, .008, { ...brass, rz: PI / 4 } );
			b.box( 'case', s * .57, .222 * y, .024, .017, .017, .008, { ...glass, rz: PI / 4 } );
		}
	}
	b.pushAt( 0, 0, .015 );
	rose( b, .241, false );
	return b.batches.case.build();
}

// A small facsimile fills the tray immediately, including offline play.
// Its origin and orientation match the long axis of the existing GLB.
function fallback() {
	const b = new Builder();
	const shaft = ( x, length, radius, finish, y = 0, z = 0 ) =>
		b.rod( 'case', [ x, y, z ], [ x + length, y, z ], radius, radius, { ...finish, capBot: true, segs: 12 } );
	shaft( -.453, .385, .091, iron );
	for ( const x of [ -.451, -.398, -.175, -.102 ] ) shaft( x, .027, .099, x < -.4 ? brass : steel );
	for ( let i = 0; i < 6; i ++ ) {
		const y = .044 * Math.sin( i * PI / 3 ), z = .044 * Math.cos( i * PI / 3 );
		shaft( -.089, .618, .017, steel, y, z );
		shaft( .529, .002, .012, black, y, z );
	}
	for ( const x of [ -.08, .12, .385, .475 ] ) {
		shaft( x, .034, .074, iron );
		shaft( x + .005, .008, .076, brass );
	}
	b.box( 'case', -.305, .045, 0, .247, .085, .224, iron );
	b.box( 'case', -.303, .036, .114, .174, .056, .013, brass );
	b.box( 'case', -.462, .05, 0, .044, .156, .227, steel );
	for ( const s of sides ) {
		b.box( 'case', -.5, .026, s * .097, .041, .15, .04, { ...iron, rz: -.19 } );
		b.box( 'case', -.402 + ( s + 1 ) * .089, .116, 0, .027, .082, .04, steel );
	}
	shaft( -.416, .214, .018, iron, .155 );
	return b.batches.case.build();
}

// Display the same TWORKS mesh as DevArmory, recoloured to match the case.
// See public/models/dev-weapons/CREDITS.md. Merge its three parts instead of
// allocating a second set of the held weapon's textures and spinning meshes.
function displayGeometry( bytes ) {
	const b = new Builder();
	const { meshes } = parseGLB( bytes );
	for ( const [ i, { geometry } ] of meshes.entries() ) {
		const { position, normal, uv } = geometry.attributes;
		const part = new Part( position.array, normal.array, uv.array, geometry.index.array );
		b.part( 'case', part, -.219, 0, 0, { ...[ iron, steel, brass ][ i ], ry: HALF } );
	}
	return b.batches.case.build();
}

function piece( name, geometry, material, group ) {
	const mesh = new Mesh( geometry, material );
	mesh.name = name;
	mesh.castShadow = mesh.receiveShadow = true;
	group.add( mesh );
	return mesh;
}

export class ChestModel {
	constructor( session, site ) {
		const { scene, camera } = session.app;
		this.camera = camera;
		this.group = new Group();
		this.group.name = 'Keeper’s strongbox';
		this.group.position.set( site.x, site.y, site.z );
		this.group.rotation.y = site.yaw ?? 0;
		this.mat = caseMaterial();
		this.case = piece( 'Oak case', base(), this.mat, this.group );
		this.lid = piece( 'Compass lid', lid(), this.mat, this.group );
		this.lid.position.set( 0, hingeY, hingeZ );
		this.simple = fallback();
		this.prize = piece( 'Keeper’s minigun', this.simple, this.mat, this.group );
		this.prize.scale.setScalar( 1.1 );
		this.prize.visible = false;
		this.time = this.open = 0;
		scene.add( this.group );
	}

	async load() {
		const url = ( import.meta.env?.BASE_URL || '/' ) + 'models/dev-weapons/minigun.glb';
		try {
			let bytes;
			if ( globalThis.__assetFile ) bytes = await globalThis.__assetFile( url );
			else {
				const response = await fetch( url );
				if ( ! response.ok ) return;
				bytes = await response.arrayBuffer();
			}
			if ( this.disposed || this.claimed ) return;
			this.detailed = displayGeometry( bytes );
		} catch {
			// Offline or incomplete asset. The procedural model remains collectible.
		}
	}

	update( dt, unlocked, claimed ) {
		this.claimed = claimed;
		this.time += dt;
		this.open = Math.min( 1, Math.max( 0, this.open + dt * ( unlocked ? 1.1 : -1.55 ) ) );
		const t = this.open, swing = t * t * ( 3 - 2 * t );
		const r = Math.max( ( t - .35 ) / .65, 0 ), rise = r * r * ( 3 - 2 * r );
		this.lid.rotation.x = -1.81 * swing;
		const distance = this.camera?.position.distanceTo( this.group.position ) ?? 0;
		this.prize.visible = ! claimed && t > 0;
		this.prize.geometry = this.detailed && distance < 18 ? this.detailed : this.simple;
		this.prize.position.y = .34 + rise * ( .35 + .012 * Math.sin( this.time * 2.3 ) );
		this.prize.rotation.y = rise * ( -.15 + .06 * Math.sin( this.time * 1.23 ) );
		this.mat.set( 'reveal', swing );
		this.mat.set( 'ember', claimed ? .38 : 1 + .12 * Math.sin( this.time * 2.8 ) + .32 * swing );
		if ( ! this.loading && ! claimed && distance < ( unlocked ? 18 : 6 ) ) {
			this.loading = this.load();
		}
	}

	dispose() {
		this.disposed = true;
		this.group.removeFromParent();
		this.case.geometry.dispose();
		this.lid.geometry.dispose();
		this.simple.dispose();
		this.detailed?.dispose();
		for ( const mesh of this.group.children ) mesh.dispose();
		this.mat.dispose();
		this.mat.uniformBlock.buffer?.destroy();
	}
}
