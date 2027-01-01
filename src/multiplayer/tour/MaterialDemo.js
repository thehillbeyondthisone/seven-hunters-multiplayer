import { Group, Mesh } from '../../engine/index.js';
import { Material } from '../../engine/render/Material.js';
import { HARD, WOOD, lin } from '../../world/Props.js';
import { Builder } from '../../world/village/GeoBuilder.js';
import { villageMaterialModule } from '../../world/village/VillageMaterials.js';
import { STATION_SURFACE_SETS } from '../../world/flannan/StationTextureFields.js';

const wood = STATION_SURFACE_SETS.find( s => s.name === 'stationWood' );
const modes = [ 'uv', 'grain', 'normals', 'lit' ];

// A teaching prop in the south-east corner of the yard. Matching board cuts
// use identical seeds and metric UVs. Only the right side changes its shader.
function rack() {
	const b = new Builder();
	const enamel = { tint: lin( 0x203f3c ), data: WOOD( .61, 0, 1 ) };
	const walnut = { tint: lin( 0x835536 ), data: WOOD( .27 ) };
	const brass = { tint: lin( 0xe5b962 ), data: HARD( .42, 0, .78, .34 ) };
	const pins = { tint: lin( 0x51361e ), data: HARD( .38, .08, .65, .4 ) };
	const timber = 'stationTimber';
	b.box( timber, 0, 1.35, -.045, 2.62, 1.38, .085, enamel );
	for ( const side of [ -1, 1 ] ) {
		const x = side * 1.08, c = side * .635;
		b.box( timber, x, .89, -.132, .09, 1.78, .09, walnut );
		b.box( timber, x, .047, -.11, .135, .094, .96, enamel );
		for ( const z of [ -.51, .29 ] ) {
			b.beam( timber, [ x, .084, z ], [ x, .66, -.132 ], .062, .075, walnut );
			b.box( 'hard', x, .05, z, .146, .098, .053, brass );
		}
		const target = side === -1 ? timber : 'study';
		// The upright stile turns the u axis through a quarter turn.
		b.box( target, c + .457, 1.395, .027, .237, 1.06, .054, { grain: 1, tint: lin( 0xcb9155 ), data: WOOD( .51 ) } );
		for ( let j = 0; j < 4; j ++ ) {
			b.box( target, c - .124, .993 + j * .268, .027, .904, .256, .054, {
				grain: 0, tint: lin( [ 0xce965a, 0xc48b50, 0xe4ad6b, 0xd39b63 ][ j ] ), data: WOOD( .19 * ( j + 1 ) ),
			} );
		}
		for ( const d of [ -1, 1 ] ) {
			b.box( 'hard', c + d * .584, 1.395, .042, .012, 1.096, .04, brass );
			b.box( 'hard', c, 1.395 + d * .543, .042, 1.165, .012, .04, brass );
			for ( const y of [ .76, 1.991 ] ) {
				const p = c + d * .568;
				b.rod( 'hard', [ p, y, .06 ], [ p, y, .077 ], .023, .018, { ...brass, segs: 12 } );
				b.box( 'hard', p, y, .078, .026, .004, .003, { ...pins, rz: side * .57 } );
			}
		}
		// A metre rule with 5 cm subdivisions above each sample.
		for ( let i = -10; i <= 10; i ++ ) {
			const h = i % 5 === 0 ? .046 : i % 2 === 0 ? .032 : .019;
			b.box( 'hard', c + i * .05, 1.957 + h / 2, .063, .006, h, .004, brass );
		}
		// Inlaid Roman numerals I and II, with a fine brass line on each side.
		for ( const offset of side < 0 ? [ 0 ] : [ -.022, .022 ] )
			b.box( 'hard', c + offset, .753, .064, .013, .082, .006, brass );
		for ( const d of [ -1, 1 ] ) {
			b.box( 'hard', c, .753 + d * .04, .064, side < 0 ? .049 : .086, .009, .006, brass );
			b.box( 'hard', c + d * .304, .753, .064, .404, .005, .006, brass );
		}
	}
	for ( const x of [ -1.267, 0, 1.267 ] ) b.box( timber, x, 1.395, .029, .075, 1.102, .066, enamel );
	for ( const [ y, h ] of [ [ .75, .18 ], [ 1.995, .11 ] ] ) b.box( timber, 0, y, .029, 2.635, h, .066, enamel );
	b.box( timber, 0, 2.072, -.01, 2.69, .045, .18, walnut );
	b.box( timber, 0, .636, -.01, 2.69, .048, .2, walnut );
	b.box( timber, 0, .328, -.135, 2.14, .086, .06, walnut );
	return b.batches;
}

function inspection( maps ) {
	return new Material( {
		name: 'Inspect station grain',
		modules: [ villageMaterialModule ],
		attributes: { vdata: 'vec4f', tint: 'vec3f' },
		varyings: { vSeed: 'f32', vTint: 'vec3f' },
		vertex: 'o.vSeed = v.vdata.x; o.vTint = v.tint;',
		textures: { tourPigment: maps[ wood.out ], tourRelief: maps[ wood.nra ] },
		uniforms: { layer: [ 'i32', 3 ], sweep: [ 'f32', 0 ] },
		surface: /* wgsl */`
	// Follow createStationTimber's metre mapping and per-board seed offsets.
	let uv = in.uv - vec2f( step( 500.0, in.uv.x ) * 1000.0, 0.0 );
	let seed = in.vs.vSeed * 137.0;
	let tile = uv / vec2f( ${ wood.mx }, ${ wood.my } ) + vec2f( vlmHash21( seed, 1.3 ), vlmHash21( seed, 7.9 ) );
	let grain = textureSample( tourPigment, smpAnisoRepeat, tile );
	let relief = textureSample( tourRelief, smpAnisoRepeat, tile );
	let slope = vlmSlopeOf( relief );
	let normal = vlmNormalFromSlope( in.P, in.N, uv, slope * 8.0 );
	let grid = uv * 10.0;
	let line = abs( fract( grid + .5 ) - .5 ) / max( fwidth( grid ), vec2f( .0001 ) );
	if ( mat.layer == 0 ) {
		// One grid square represents 10 cm of the original metric UVs.
		let ramp = mix( vec3f( .018, .08, .17 ), vec3f( .81, .11, .07 ), uv.x );
		let fill = ramp + vec3f( .03, .55, .28 ) * min( uv.y * 4.0, 1.0 );
		s.albedo = mix( fill, vec3f( .98, .92, .69 ), 1.0 - smoothstep( .35, 1.2, min( line.x, line.y ) ) );
	} else if ( mat.layer == 1 ) {
		// Separate grain from wood stain and enlarge its contrast.
		s.albedo = vec3f( .045 + .55 * smoothstep( .69, 1.08, grain.r ) );
	} else if ( mat.layer == 2 ) {
		let tangent = normalize( vec3f( slope * 18.0, 1.0 ) );
		let rgb = tangent * .5 + .5;
		s.albedo = rgb * rgb;
	} else {
		// An illustrative raking light passes over the raised grain. Only
		// the sample sees this light, leaving the shared island unchanged.
		let light = normalize( vec3f( .42, cos( mat.sweep ), .29 ) );
		let beam = exp( -pow( abs( in.P.y - 82.0 - .57 * sin( mat.sweep ) ) * 3.7, 2.0 ) );
		s.albedo = grain.rgb * in.vs.vTint;
		s.normal = normal;
		s.roughness = relief.b;
		s.ao = relief.a;
		s.emissive = s.albedo * vec3f( 1.0, .82, .6 ) * max( dot( light, normal ), 0.0 ) * beam * 1.6;
	}
	if ( mat.layer != 3 ) { s.emissive = s.albedo * .18; }
`,
	} );
}

export class MaterialDemo {
	constructor( session ) {
		const { scene, village } = session.app;
		const maps = village.textures.textures;
		this.maps = [ maps[ wood.out ], maps[ wood.nra ] ];
		this.study = inspection( maps );
		this.group = new Group();
		this.group.name = 'Station timber samples';
		this.group.position.set( 6, 80.6, 14 );
		for ( const [ key, batch ] of Object.entries( rack() ) ) {
			const mesh = new Mesh( batch.build(), key === 'study' ? this.study : village.materials[ key ] );
			mesh.name = 'Timber sample · ' + key;
			mesh.castShadow = mesh.receiveShadow = true;
			mesh.onBeforeRender = () => village.textures.bake();
			this.group.add( mesh );
		}
		this.set( 'lit' );
		scene.add( this.group );
	}

	set( mode ) {
		if ( ! modes.includes( mode ) ) return;
		this.mode = mode;
		this.study.set( 'layer', modes.indexOf( mode ) );
	}

	update( dt ) {
		this.study.uniforms.sweep.value += dt * 1.3;
	}

	info() {
		const [ map ] = this.maps;
		if ( this.mode === 'uv' ) return '10 cm grid · U follows the grain · ' + wood.mx + ' × ' + wood.my + ' m per tile';
		if ( this.mode === 'normals' ) return 'Slope ×18 · RG normal · B roughness · A occlusion';
		const bytes = this.maps.reduce( ( n, t ) => n + t.width * t.height * 4, 0 );
		if ( this.mode === 'grain' ) return 'Two ' + map.width + ' × ' + map.height + ' maps · ' + bytes / 1048576 + ' MiB raw · 0 tile images fetched';
		let mipBytes = 0;
		for ( const t of this.maps ) for ( let i = 0; i < t.mipLevelCount; i ++ )
			mipBytes += 4 * Math.max( 1, t.width >> i ) * Math.max( 1, t.height >> i );
		return 'Slope ×8 · ' + ( mipBytes / 1048576 ).toFixed( 2 ) + ' MiB incl. mips · 0 tile images fetched';
	}

	dispose() {
		this.group.removeFromParent();
		for ( const mesh of this.group.children ) { mesh.geometry.dispose(); mesh.dispose(); }
		this.study.dispose();
	}
}
