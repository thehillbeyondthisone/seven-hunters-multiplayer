import { Mesh, PlaneGeometry, Vector3 } from '../../engine/index.js';
import { Material } from '../../engine/render/Material.js';
import { LAYERS } from '../../core/SceneRenderer.js';
import { G } from '../../core/Globals.js';
import { Builder, gridPart } from '../../world/village/GeoBuilder.js';
import { lin } from '../../world/Props.js';

const TAU = 2 * Math.PI;
const finish = ( color, metal = 0, glow = 0, cloth = 0 ) => ( { tint: lin( color ), data: [ metal, glow, cloth, 0 ] } );
const gold = finish( 0xeeb25c, .78, .12 ), wood = finish( 0x71442b ), linen = finish( 0xffefd0, 0, .27 );
const paint = guest => guest ? 0x03dec9 : 0xff4229;

function pennant( guest ) {
	const b = new Builder();
	b.cyl( 'mast', 0, -.2, 0, .024, .04, 2.54, wood );
	for ( const h of [ .1, .18, .96, 1.59, 2.2, 2.28 ] ) b.cyl( 'mast', 0, h, 0, .046, .046, .052, gold );
	b.lathe( 'mast', 0, 2.3, 0, [ [ .025, 0 ], [ .085, .1 ], [ .015, .22 ] ], finish( paint( guest ), .14, 2 ) );
	b.torus( 'mast', 0, 2.4, 0, .135, .015, { ...gold, rx: Math.PI / 2 } );
	b.rod( 'mast', [ -.026, .96, .03 ], [ -.045, 2.25, .03 ], .008, .008, linen );
	// Swallowtail with a cream saltire. Keep the luff attached to the spar
	// while the fly billows and the two tails ripple at different phases.
	b.part( 'mast', gridPart( 28, 10, ( i, j ) => {
		const u = i / 28, v = j / 10;
		return { p: [ .03 + u * ( 1.2 - .31 * ( 1 - Math.abs( 2 * v - 1 ) ) ), 1.6 + v * .61, 0 ],
			n: [ 0, 0, 1 ], uv: [ u, v ] };
	} ), 0, 0, 0, finish( paint( guest ), 0, .32, 1 ) );
	return b.batches.mast.build();
}

function parachute( guest ) {
	const b = new Builder();
	for ( let k = 0; k < 12; k ++ ) {
		const a = TAU * k / 12, x = Math.cos( a ), z = Math.sin( a );
		b.rod( 'silk', [ 0, .1, 0 ], [ x * 1.38, 1.97, z * 1.38 ], .009, .006, linen );
		b.part( 'silk', gridPart( 4, 6, ( i, j ) => {
			const phi = a + TAU * i / 48, t = j / 6 * 1.51;
			const r = ( 1.38 + .09 * Math.sin( i * Math.PI / 4 ) ) * Math.cos( t );
			const x = Math.cos( phi ), z = Math.sin( phi );
			return { p: [ x * r, 1.97 + Math.sin( t ), z * r ], n: [ x * Math.cos( t ), Math.sin( t ), z * Math.cos( t ) ], uv: [ i / 4, j / 6 ] };
		} ), 0, 0, 0, k % 2 ? linen : finish( paint( guest ), 0, .68 ) );
	}
	return b.batches.silk.build();
}

function fabric() {
	return new Material( {
		name: 'Signal silk', side: 'double', attributes: { tint: 'vec3f', vdata: 'vec4f' }, varyings: { finish: 'vec3f' },
		vertex: /* wgsl */`
			v.color = vec4f( v.tint, 1.0 );
			o.finish = v.vdata.xyz;
			if ( v.vdata.z > .5 ) {
				let wind = clamp( frame.windSpeed / 13.0, .0, 1.0 );
				let times = frame.time - vec2f( 0, frame.dt );
				let t = v.position.x * 8.0 - times * 7.5 + v.uv.y * 1.4;
				let z = v.uv.x * ( .115 * sin( t ) + .036 * sin( t * 2.2 ) );
				let y = v.uv.x * ( .055 * sin( t * .7 ) - .33 * ( 1.0 - wind ) );
				v.worldOffset = ( v.model * vec4f( 0, y.x, z.x, 0 ) ).xyz;
				v.prevWorldOffset = ( v.prevModel * vec4f( 0, y.y, z.y, 0 ) ).xyz;
				v.normal = normalize( vec3f( -.9 * cos( t.x ) * v.uv.x, -.17 * sin( t.x ), 1.0 ) );
			}
		`,
		surface: /* wgsl */`
			s.metalness = in.vs.finish.x;
			s.roughness = .76 - s.metalness * .5;
			if ( in.vs.finish.z > .5 ) {
				let q = abs( in.uv - vec2f( .36, .5 ) );
				let stripe = min( abs( q.x - q.y * .64 ), .532 - q.y );
				s.albedo = mix( vec3f( 1.0, .89, .65 ), s.albedo, smoothstep( .038, .055, stripe ) );
			}
			s.emissive = s.albedo * in.vs.finish.y * mix( 1.0, .21, frame.night );
		`,
	} );
}

// One draw for the bright core, halo and drifting embers. After the silk
// opens, the streak of light becomes a fountain of short falling sparks.
function sparks( guest ) {
	const geo = new PlaneGeometry( 2, 2 );
	geo.instanceCount = 74;
	const mesh = new Mesh( geo, new Material( {
		name: 'Signal star', color: paint( guest ), lit: false, transparent: true, blending: 'additive', side: 'double',
		uniforms: { age: [ 'f32', 0 ], vel: [ 'vec3f', new Vector3() ] },
		varyings: { energy: 'f32' },
		vertex: /* wgsl */`
			let id = f32( v.instance );
			let t = fract( id * .618 + mat.age * 1.52 );
			let lag = min( mat.age, t * .65 );
			let drift = vec3f( cos( id * 2.4 ), sin( id * 1.4 ) - 4.9 * lag, sin( id * 2.4 ) );
			let p = v.model[3].xyz + select( ( drift - mat.vel ) * lag, vec3f(0), id < 2.0 );
			let r = max( 1.0, length( p - frame.cameraPos ) * .013 );
			let radius = r * select( .11 * ( 1.0 - .68 * t ), select( 2.4, .36, id < 1.0 ), id < 2.0 );
			o.energy = select( 7.0 * ( 1.0 - t ), select( .9, 20.0, id < 1.0 ), id < 2.0 );
			v.worldOffset = p - v.model[3].xyz + ( transpose( frame.view ) * vec4f( v.position.xy * radius, 0, 0 ) ).xyz;
			v.position = vec3f( 0.0 );
		`,
		surface: /* wgsl */`
			let d = length( in.uv - .5 ) * 2.0;
			let light = in.vs.energy * max( .0, 1.0 - d ) * exp( -4.0 * d * d );
			s.albedo = ( mat.color + vec3f( .03 + .014 * light ) ) * light * mix( 1.0, .32, frame.night )
				* ( 1.0 - smoothstep( 11.0, 13.0, mat.age ) );
		`,
	} ) );
	mesh.layers.set( LAYERS.TRANSPARENT );
	mesh.frustumCulled = false;
	return mesh;
}

export class Signals {
	constructor( app, guest ) {
		const cloth = fabric();
		this.flag = new Mesh( pennant( guest ), cloth );
		this.flag.name = 'Keeper’s pennant';
		this.flag.castShadow = true;
		this.chute = new Mesh( parachute( guest ), cloth );
		this.flare = sparks( guest );
		app.scene.add( this.flag, this.chute, this.flare );
		this.clear();
	}

	clear() {
		this.flight = null;
		this.flag.visible = this.chute.visible = this.flare.visible = false;
	}

	update( now ) {
		const w = G.windDir.value;
		if ( this.flag.visible ) this.flag.rotation.y = -Math.atan2( w.y, w.x );
		const f = this.flight;
		if ( ! f || now - f.start >= 13 ) {
			this.flight = null;
			this.chute.visible = this.flare.visible = false;
			return;
		}
		const t = Math.max( 0, now - f.start ), ascent = Math.min( t, 2.5 ), drift = t - ascent;
		const x = -Math.sin( f.yaw ), z = -Math.cos( f.yaw ), travel = 1 + ascent * ( 16 - 3.2 * ascent );
		const pos = this.flare.position.fromArray( f.origin );
		pos.x += travel * x + drift * f.dx;
		pos.z += travel * z + drift * f.dz;
		pos.y += ascent * ( 20 - ascent * 4 ) - drift * 1.63;
		this.flare.visible = true;
		this.flare.material.set( 'age', t );
		const vel = this.flare.material.uniforms.vel.value;
		if ( drift > 0 ) vel.set( f.dx, 0, f.dz );
		else vel.set( x * ( 16 - 6.4 * t ), 20 - 8 * t, z * ( 16 - 6.4 * t ) );
		this.chute.visible = drift > 0;
		this.chute.position.copy( pos );
		this.chute.scale.setScalar( Math.min( 1, drift * 2.5, 13 - t ) );
		this.chute.rotation.set( .16 * Math.sin( t * 2 ), t * .45, .14 * Math.cos( t * 1.6 ) );
	}
}
