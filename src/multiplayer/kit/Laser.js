import { Mesh, PlaneGeometry, Vector3 } from '../../engine/index.js';
import { GPU, G, LAYERS, Material, StorageBuffer, ComputeKernel, commonModule } from '../../engine/webgpu.js';
import { Builder } from '../../world/village/GeoBuilder.js';
import { lin } from '../../world/Props.js';

const RANGE = 900;
const CORAL = [ 1, .035, .018 ], TURQUOISE = [ .006, .88, .63 ];
const up = new Vector3( 0, 1, 0 );

// A little turned brass sight with a ribbed enamel grip. The origin is
// the lens, so the luminous ribbon always starts at the end of the tool.
function sight() {
	const b = new Builder();
	const brass = { tint: lin( 0xe2b66b ), data: [ .78, 0, 0, 0 ] };
	const lens = { tint: lin( 0x172931 ), data: [ .3, 1, 0, 0 ] };
	b.cyl( 'pen', 0, -.244, 0, .022, .022, .235, { tint: lin( 0x10343c ), segs: 20, capBot: true } );
	for ( const y of [ -.242, -.184, -.175, -.084, -.075, -.042 ] ) {
		b.cyl( 'pen', 0, y, 0, .023, .023, .005, { ...brass, segs: 20, capBot: true } );
	}
	b.lathe( 'pen', 0, 0, 0, [ [ .021, -.033 ], [ .028, -.027 ], [ .028, -.009 ], [ .022, -.002 ], [ .016, -.002 ] ], { ...brass, segs: 20 } );
	b.cyl( 'pen', 0, -.021, 0, .0285, .0285, .005, { ...lens, segs: 20 } );
	b.cyl( 'pen', 0, -.008, 0, .016, .016, .008, { ...lens, segs: 20 } );
	b.box( 'pen', 0, -.12, .021, .013, .047, .006, brass );
	b.box( 'pen', 0, -.11, .025, .008, .014, .005, lens );
	return new Mesh( b.batches.pen.build(), new Material( {
		name: 'Brass sight', attributes: { tint: 'vec3f', vdata: 'vec4f' }, varyings: { trim: 'vec2f', body: 'f32' },
		uniforms: { jewel: [ 'vec3f', new Vector3() ] },
		vertex: 'v.color = vec4f( v.tint, 1.0 ); o.trim = v.vdata.xy; o.body = v.position.y;',
		surface: /* wgsl */`
			s.metalness = in.vs.trim.x;
			s.roughness = .47 - .22 * s.metalness;
			s.albedo *= .93 + .07 * sin( in.vs.body * 1470.0 );
			s.emissive = mat.jewel * in.vs.trim.y * mix( 1.6, .26, frame.night );
		`,
	} ) );
}

// Sample the real scene, including skinned actors, moving doors and displaced
// ocean. The probe runs after the water pass and never waits for the GPU. Both
// pointers deliberately leave the scene depth untouched.
class DepthProbe {
	constructor( renderer ) {
		this.out = new StorageBuffer( { label: 'Laser range', count: 2 } );
		this.kernel = new ComputeKernel( {
			label: 'Laser range', modules: [ commonModule ],
			bindings: {
				laserDepth: { texture: () => renderer.sceneRT.depthTexture },
				laserHit: { storage: this.out, access: 'read_write' },
			},
			code: /* wgsl */`
			@compute @workgroup_size( 1 )
			fn main() {
				// The reticle is at the unjittered centre. Interpolate reversed
				// depth across a face but never average across a silhouette.
				let p = .5 * ( vec2f( 1 ) + frame.jitter * vec2f( 1, -1 ) ) * frame.resolution;
				let base = vec2i( floor( p - .5 ) );
				let f = fract( p - .5 );
				let d = vec4f( textureLoad( laserDepth, base, 0 ),
					textureLoad( laserDepth, base + vec2i( 1, 0 ), 0 ),
					textureLoad( laserDepth, base + vec2i( 0, 1 ), 0 ),
					textureLoad( laserDepth, base + vec2i( 1, 1 ), 0 ) );
				let nearest = textureLoad( laserDepth, vec2i( p ), 0 );
				let filtered = mix( mix( d.x, d.y, f.x ), mix( d.z, d.w, f.x ), f.y );
				let z = select( nearest, filtered, all( abs( d - nearest ) < vec4f( nearest * .04 ) ) );
				laserHit[ 0 ] = vec4f( frame.cameraPos, min( viewDepth( z ), ${ RANGE }.0 ) );
				laserHit[ 1 ] = vec4f( -frame.invView[ 2 ].xyz, 0 );
			}`,
		} );
		this.staging = GPU.device.createBuffer( { label: 'Laser sample', size: this.out.byteLength,
			usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST } );
		this.eye = new Vector3();
		this.forward = new Vector3();
		this.frame = -Infinity;
	}

	request() {
		// One in flight. Skip requests while the pipeline is compiling or the
		// previous sample is awaiting mapping, even on a very slow renderer.
		if ( this.pending || ! this.kernel.handle.pipeline ) return;
		const frame = GPU.frame;
		this.pending = true;
		GPU.onSubmit( encoder => {
			this.kernel.dispatch( 1 );
			encoder.copyBufferToBuffer( this.out.getGPU(), 0, this.staging, 0, this.out.byteLength );
		}, () => {
			if ( this.disposed ) return this.destroy();
			this.staging.mapAsync( GPUMapMode.READ ).then( () => {
				const data = new Float32Array( this.staging.getMappedRange() );
				this.eye.fromArray( data );
				this.distance = data[ 3 ];
				this.forward.fromArray( data, 4 );
				this.staging.unmap();
				this.frame = frame;
			} ).catch( () => { this.frame = -Infinity; } ).finally( () => {
				this.pending = false;
				if ( this.disposed ) this.destroy();
			} );
		} );
	}

	range( eye, forward ) {
		this.request();
		// Reproject along the current sightline. Discard samples from before
		// a camera cut, a sharp turn, or a long pause in aiming.
		if ( GPU.frame - this.frame > 5 || this.forward.dot( forward ) < .999 ||
			this.eye.distanceToSquared( eye ) > .25 || ! ( this.distance > .14 ) ) return null;
		if ( this.distance >= RANGE ) return RANGE;
		const d = this.distance + this.forward.dot( this.eye ) - this.forward.dot( eye );
		return d > .14 ? Math.min( RANGE, d ) : null;
	}

	dispose() {
		this.disposed = true;
		if ( ! this.pending ) this.destroy();
	}

	destroy() {
		this.out.destroy();
		this.staging.destroy();
	}
}

// Immediate approximate range on the first frame, during fast turns or in
// views without a depth texture. Only the local player needs to cast a ray.
function fallbackRange( app, eye, dir ) {
	const hit = app.colliders?.raycast( eye, dir, RANGE ) ?? RANGE;
	const limit = hit > .14 ? Math.min( hit, RANGE ) : RANGE;
	const sea = app.extremeSea, level = G.seaLevel.value;
	const surface = ( x, z ) => level + ( sea?.active ? sea.sample( x, z ).height : 0 );
	const above = eye.y > surface( eye.x, eye.z );
	const crossed = t => {
		const x = eye.x + t * dir.x, y = eye.y + t * dir.y, z = eye.z + t * dir.z;
		return y <= app.terrainData.heightAt( x, z ) || ( y > surface( x, z ) ) !== above;
	};
	let lo = 0;
	for ( let hi = .15; hi < limit; hi += Math.min( 3, hi * .025 + .15 ) ) {
		if ( crossed( hi ) ) {
			for ( let i = 0; i < 10; i ++ ) {
				const mid = ( hi + lo ) * .5;
				if ( crossed( mid ) ) hi = mid;
				else lo = mid;
			}
			return Math.max( .14, hi );
		}
		lo = hi;
	}
	return limit;
}

// One draw per player. Instance 0 is a camera-facing ribbon, 1 the contact
// spot and 2 the tiny glint at the aperture. Size them in screen pixels so
// the other keeper can still pick out a detail across the bay.
function pointer( geometry, firstPerson ) {
	const material = new Material( {
		name: 'Keeper laser', lit: false, transparent: true, blending: 'premultiplied',
		side: 'double', depthWrite: false, underwaterLighting: 'none',
		uniforms: {
			hand: [ 'vec3f', new Vector3() ], spot: [ 'vec3f', new Vector3() ],
			firstPerson: [ 'f32', firstPerson ? 1 : 0 ],
		},
		varyings: { part: 'f32' },
		vertex: /* wgsl */`
		let right = frame.invView[ 0 ].xyz;
		let up = frame.invView[ 1 ].xyz;
		let back = frame.invView[ 2 ].xyz;
		var a = mat.hand - frame.cameraPos;
		var b = mat.spot - frame.cameraPos;
		if ( mat.firstPerson > .5 ) {
			// For the holder the beam always projects to the reticle. Draw
			// that projection near the eye so it can't disappear into a wall
			// while a new range sample is in flight after a sharp turn.
			let depth = frame.near * 1.3;
			a *= depth / max( -dot( a, back ), .01 );
			b = -back * depth;
		}
		let pixel = 2.0 / ( frame.proj[ 1 ][ 1 ] * frame.resolution.y )
			* clamp( frame.resolution.y / frame.outputResolution.y, .68, 1.0 );
		let uv = v.uv * 2.0 - 1.0;
		// Bias the luminous contact slightly off the receiving surface. Pull
		// along the viewing ray, preserving exact screen-space alignment.
		let end = b * ( 1.0 - min( .10, .012 / max( length( b ), .01 ) + 2.0 * pixel ) );
		var p: vec3f;
		if ( v.instance == 0u ) {
			let axis = cross( a, end );
			let side = axis / max( length( axis ), .000001 );
			p = mix( a, end, v.uv.y );
			p += side * uv.x * 6.0 * pixel * abs( dot( p, back ) );
		} else {
			p = select( a, end, v.instance == 1u );
			let radius = select( 7.0, 15.0, v.instance == 1u );
			p += ( right * uv.x + up * uv.y ) * radius * pixel * abs( dot( p, back ) );
		}
		o.part = f32( v.instance );
		v.useWorld = true;
		v.worldPos = frame.cameraPos + p;
		v.worldNormal = back;
		`,
		output: /* wgsl */`
		let uv = in.uv * 2.0 - 1.0;
		let power = mix( 1.0, .19, frame.night );
		var glow: vec3f;
		var opacity: f32;
		if ( in.vs.part < .5 ) {
			let x = uv.x * uv.x;
			let core = exp( -40.0 * x );
			let bloom = exp( -4.8 * x );
			glow = mat.color * ( 2.65 * core + .26 * bloom );
			opacity = .76 * core + .2 * bloom;
		} else {
			let r2 = dot( uv, uv );
			let core = exp( -35.0 * r2 );
			let bloom = exp( -5.0 * r2 );
			let flare = exp( -175.0 * r2 );
			glow = mat.color * ( 4.2 * core + .57 * bloom ) + vec3f( 3.0 * flare );
			opacity = min( 1.0, 1.35 * core + .44 * bloom );
		}
		r.color = vec4f( glow * power, opacity );
		if ( mat.firstPerson > .5 ) { r.velocity = vec4f( 0 ); }
		`,
	} );
	const mesh = new Mesh( geometry, material );
	mesh.layers.set( LAYERS.TRANSPARENT );
	mesh.visible = mesh.frustumCulled = false;
	mesh.renderOrder = 120;
	return mesh;
}

export class Laser {
	constructor( session ) {
		this.session = session;
		const geometry = new PlaneGeometry();
		geometry.instanceCount = 3;
		this.local = pointer( geometry, true );
		this.remote = pointer( geometry, false );
		this.mine = sight();
		this.theirs = new Mesh( this.mine.geometry, this.mine.material.clone() );
		this.mine.visible = this.theirs.visible = false;
		this.dir = new Vector3();
		session.app.scene.add( this.local, this.remote, this.mine, this.theirs );
	}

	aim() {
		const { app } = this.session;
		const eye = app.camera.getWorldPosition( new Vector3() );
		const forward = app.camera.getWorldDirection( new Vector3() );
		if ( GPU.device && app.sceneRenderer?.sceneRT?.depthTexture && ! app.xr?.active ) {
			this.probe ??= new DepthProbe( app.sceneRenderer );
			const d = this.probe.range( eye, forward );
			if ( d !== null ) return eye.addScaledVector( forward, d );
		}
		return eye.addScaledVector( forward, fallbackRange( app, eye, forward ) );
	}

	update( dt, localPoint, remotePoint ) {
		const { app, guest, partner, remote } = this.session;
		this.local.visible = !! localPoint;
		this.remote.visible = !! ( remotePoint && remote );
		this.mine.visible = this.local.visible;
		this.theirs.visible = this.remote.visible && partner.group.visible;
		if ( localPoint ) {
			const m = this.local.material;
			m.color.setRGB( ...( guest ? TURQUOISE : CORAL ) );
			m.uniforms.spot.value.copy( localPoint );
			this.mine.material.uniforms.jewel.value.fromArray( guest ? TURQUOISE : CORAL );
			this.mine.position.set( .224, -.196, -.48 ).applyQuaternion( app.camera.quaternion ).add( app.camera.position );
			this.dir.set( -.12, .105, -1 ).normalize().applyQuaternion( app.camera.quaternion );
			this.mine.quaternion.setFromUnitVectors( up, this.dir );
			m.uniforms.hand.value.copy( this.mine.position );
		}
		if ( this.remote.visible ) {
			const m = this.remote.material, hand = m.uniforms.hand.value;
			m.color.setRGB( ...( guest ? CORAL : TURQUOISE ) );
			m.uniforms.spot.value.copy( remotePoint );
			if ( partner.group.visible && partner.model.nodeWorld( 'Bip01 R Hand', hand ) ) {
				partner.group.localToWorld( hand );
				hand.y += .028;
				this.dir.subVectors( remotePoint, hand ).normalize();
				hand.addScaledVector( this.dir, .167 );
				this.theirs.position.copy( hand );
				this.theirs.quaternion.setFromUnitVectors( up, this.dir );
				this.theirs.material.uniforms.jewel.value.fromArray( guest ? CORAL : TURQUOISE );
			} else {
				this.theirs.visible = false;
				const c = Math.cos( remote.yaw ), s = Math.sin( remote.yaw );
				hand.set( .26 * c - .43 * s, -.29, -.26 * s - .43 * c ).add( remote );
			}
		}
	}

	dispose() {
		this.probe?.dispose();
		this.local.geometry.dispose();
		this.mine.geometry.dispose();
		for ( const mesh of [ this.local, this.remote, this.mine, this.theirs ] ) {
			mesh.removeFromParent();
			mesh.material.dispose();
		}
	}
}
