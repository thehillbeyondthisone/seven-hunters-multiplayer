import { Vector2, Vector3, Mesh, PlaneGeometry } from '../engine/index.js';
import { UniformBlock, StorageBuffer, ShaderModule, Material, commonModule, LAYERS } from '../engine/webgpu.js';
import { G } from '../core/Globals.js';
import { ShallowSea } from './ShallowSea.js';

// Attached before the ocean composes its shaders. No simulation runs until an
// event is launched; its zero field contributes nothing to an ordinary watch.
export class ExtremeSea {
	constructor( app ) {
		this.app = app; this.active = false; this.age = 0; this.kind = null;
		this.tsunamiHeight = 10;
		this.res = 160; this.size = 1536;
		this.data = new StorageBuffer( { label: 'extremeSeaField', count: this.res ** 2, type: 'vec4f', data: new Float32Array( this.res ** 2 * 4 ) } );
		this.params = new UniformBlock( 'ExtremeSeaParams', {
			enabled: [ 'f32', 0 ], size: [ 'f32', this.size ], res: [ 'u32', this.res ], grid: [ 'f32', 0 ],
			min: [ 'vec2f', new Vector2( - this.size / 2, - this.size / 2 ) ], probe: [ 'vec2f', new Vector2( -1, -1 ) ],
			blast: [ 'vec4f', [ 0, 0, - 1, 0 ] ],
		}, { label: 'extremeSea' } );
		this.module = new ShaderModule( { name: 'extremeSea', deps: [ commonModule ], uniforms: this.params, uniformName: 'extremeSeaP', bindings: { extremeSeaField: { storage: this.data, access: 'read' } }, code: /* wgsl */`
fn extremeSeaSample( xz: vec2f ) -> vec4f {
	if ( extremeSeaP.enabled < 0.5 ) { return vec4f( 0.0 ); }
	let uv = ( xz - extremeSeaP.min ) / extremeSeaP.size;
	if ( any( uv <= vec2f( 0.0 ) ) || any( uv >= vec2f( 1.0 ) ) ) { return vec4f( 0.0 ); }
	let p = clamp( uv * f32( extremeSeaP.res ) - 0.5, vec2f( 0.0 ), vec2f( f32( extremeSeaP.res ) - 1.001 ) );
	let q = vec2u( floor( p ) ); let t = fract( p ); let i = q.y * extremeSeaP.res + q.x;
	let a = extremeSeaField[ i ]; let b = extremeSeaField[ i + 1u ];
	let c = extremeSeaField[ i + extremeSeaP.res ]; let d = extremeSeaField[ i + extremeSeaP.res + 1u ];
	let weights = vec4f( ( 1.0 - t.x ) * ( 1.0 - t.y ), t.x * ( 1.0 - t.y ), ( 1.0 - t.x ) * t.y, t.x * t.y ) * smoothstep( vec4f( 0.005 ), vec4f( 0.1 ), vec4f( a.w, b.w, c.w, d.w ) );
	let sum = dot( weights, vec4f( 1.0 ) );
	let state = ( a * weights.x + b * weights.y + c * weights.z + d * weights.w ) / max( sum, 0.00001 );
	let border = smoothstep( 0.0, 0.07, min( min( uv.x, uv.y ), min( 1.0 - uv.x, 1.0 - uv.y ) ) );
	// Deep surge water stays clear; whitewater belongs to fast shallow bores.
	let froude = length( state.yz ) / sqrt( 9.81 * max( state.w, 0.1 ) );
	let foam = smoothstep( 0.65, 1.4, froude ) * ( 1.0 - smoothstep( 6.0, 24.0, state.w ) );
	return vec4f( state.xyz, foam ) * border * select( 0.0, 1.0, sum > 0.00001 );
}
fn extremeSeaNormal( xz: vec2f ) -> vec3f {
	let e = extremeSeaP.size / f32( extremeSeaP.res );
	let dx = extremeSeaSample( xz + vec2f( e, 0.0 ) ).x - extremeSeaSample( xz - vec2f( e, 0.0 ) ).x;
	let dz = extremeSeaSample( xz + vec2f( 0.0, e ) ).x - extremeSeaSample( xz - vec2f( 0.0, e ) ).x;
	return normalize( vec3f( - dx / ( 2.0 * e ), 1.0, - dz / ( 2.0 * e ) ) );
}` } );
		// Fragment-only study. Keep derivatives out of the water query and plume.
		this.gridModule = new ShaderModule( { name: 'seaGrid', deps: [ this.module ], code: GRID } );
		// Precompile includes hidden meshes. Warm the burst during loading so its
		// short lifetime cannot elapse while the first-use pipeline compiles.
		this.makePlume(); this.plume.visible = false;
	}
	get gridVisible() { return this.params.fields.grid.value === 1; }
	setGrid( visible ) { this.params.fields.grid.value = visible ? 1 : 0; }
	probeCell( x, z ) {
		const { min, probe } = this.params.fields;
		const dx = this.size / this.res;
		if ( x === undefined ) probe.value.set( -1, -1 );
		else probe.value.set( Math.floor( ( x - min.value.x ) / dx ), Math.floor( ( z - min.value.y ) / dx ) );
	}
	setTsunamiHeight( value ) {
		if ( Number.isFinite( Number( value ) ) ) this.tsunamiHeight = Math.max( 1, Math.min( 250, Number( value ) ) );
		return this.tsunamiHeight;
	}
	launch( kind, { height = this.tsunamiHeight } = {} ) {
		if ( ! [ 'tsunami', 'blast' ].includes( kind ) ) return false;
		const a = this.app, l = a.terrainData.landing( 'west' );
		const out = new Vector3( l.dir[ 0 ], 0, l.dir[ 1 ] ).normalize();
		const amplitude = this.setTsunamiHeight( height );
		const width = Math.max( 65, amplitude * 3 );
		const distance = kind === 'tsunami' ? 320 : 145;
		let x = l.stage.x + out.x * distance, z = l.stage.z + out.z * distance;
		if ( kind === 'blast' ) {
			// Put the source in the sea in front of the camera when possible, otherwise
			// use the west geo. Never put an underwater source inside dry terrain.
			const f = new Vector3( 0, 0, - 1 ).applyQuaternion( a.camera.quaternion ); f.y = 0; f.normalize();
			for ( const d of [ 65, 95, 140, 200 ] ) {
				const px = a.camera.position.x + f.x * d, pz = a.camera.position.z + f.z * d;
				if ( Math.abs( px ) < 430 && Math.abs( pz ) < 430 && a.terrainData.heightAt( px, pz ) < - 3 ) { x = px; z = pz; break; }
			}
		}
		this.solver = new ShallowSea( { heightAt: ( x, z ) => a.terrainData.heightAt( x, z ), res: this.res, size: this.size, level: G.seaLevel.value } );
		if ( kind === 'tsunami' ) this.solver.seedTsunami( { x, z, nx: - out.x, nz: - out.z, amplitude, width } );
		else this.solver.seedBlast( { x, z } );
		this.kind = kind; this.age = 0; this.active = true; this.params.fields.enabled.value = 1;
		this.params.fields.blast.value = [ x, z, kind === 'blast' ? 0 : - 1, G.seaLevel.value ];
		this.data.write( this.solver.field );
		if ( kind === 'blast' ) { this.makePlume(); this.plume.visible = true; this.boom( x, z ); }
		else if ( this.plume ) this.plume.visible = false;
		return true;
	}
	reset() {
		this.active = false; this.kind = null; this.params.fields.enabled.value = 0;
		this.solver = null; if ( this.plume ) this.plume.visible = false;
	}
	update( dt ) {
		if ( ! this.active ) return;
		dt = Math.max( 0, Math.min( 0.1, Number.isFinite( dt ) ? dt : 0 ) ); this.age += dt;
		this.solver.update( dt ); this.data.write( this.solver.field );
		if ( this.kind === 'blast' ) {
			const b = this.params.fields.blast.value; this.params.fields.blast.value = [ b[ 0 ], b[ 1 ], this.age, b[ 3 ] ];
			if ( this.plume ) this.plume.visible = this.age < 5;
		}
		if ( this.age > ( this.kind === 'tsunami' ? 180 : 90 ) ) this.reset();
	}
	sample( x, z ) { return this.active ? this.solver.sample( x, z ) : { height: 0, u: 0, v: 0, foam: 0 }; }
	makePlume() {
		if ( this.plume ) return;
		const material = new Material( { name: 'Undersea blast water plume', modules: [ this.module, this.app.terrainGPU.module ], lit: false, transparent: true, blending: 'premultiplied', depthWrite: false, side: 'double', underwaterLighting: 'none', varyings: { vPlume: 'vec3f' }, vertex: /* wgsl */`
	let id = f32( v.instance );
	let h = fract( sin( vec3f( id * 1.37 + 0.1, id * 2.53 + 1.7, id * 3.11 + 3.7 ) ) * 43758.5453 );
	let t = extremeSeaP.blast.z - h.z * 0.12; let a = h.y * 6.283185;
	let speed = 2.0 + ( 1.0 - h.x ) * 10.0 + h.z * 3.0;
	let origin = vec3f( extremeSeaP.blast.x, extremeSeaP.blast.w, extremeSeaP.blast.y );
	let vel = vec3f( cos( a ) * speed, 22.0 + h.x * 32.0, sin( a ) * speed );
	let p = origin + vel * t + vec3f( 0.0, -4.905 * t * t, 0.0 );
	let camRight = vec3f( frame.invView[ 0 ].xyz ); let camUp = vec3f( frame.invView[ 1 ].xyz );
	let uv = v.uv * 2.0 - 1.0; let radius = ( 0.25 + h.z * 0.9 ) * ( 1.0 + max( t, 0.0 ) * 0.6 );
	let live = t > 0.0 && t < 5.0 && p.y > max( terrainHeightAt( p.xz ), frame.seaLevel ) && extremeSeaP.enabled > 0.5;
	v.useWorld = true; v.worldPos = select( vec3f( 0.0, -1e5, 0.0 ), p + ( camRight * uv.x + camUp * uv.y ) * radius, live );
	v.prevWorldPos = v.worldPos - vel * frame.dt; v.worldNormal = normalize( frame.cameraPos - p + vec3f( 0.001 ) );
	o.vPlume = vec3f( uv, select( 0.0, ( 1.0 - smoothstep( 2.0, 5.0, t ) ) * 0.45, live ) );
`, surface: /* wgsl */`
	let q = in.vs.vPlume; let alpha = ( 1.0 - smoothstep( 0.2, 1.0, dot( q.xy, q.xy ) ) ) * q.z;
	if ( alpha < 0.005 ) { discard; } s.alpha = alpha;
	s.albedo = ( frame.skyIrradiance * 1.2 + frame.sunColor * 0.08 ) * alpha;
`, output: 'r.color = vec4f( s.albedo, s.alpha );' } );
		const geometry = new PlaneGeometry( 1, 1 ); geometry.instanceCount = 1800;
		this.plume = new Mesh( geometry, material ); this.plume.frustumCulled = false; this.plume.castShadow = false;
		this.plume.layers.set( LAYERS.TRANSPARENT ); this.plume.renderOrder = 24; this.app.scene.add( this.plume );
	}
	boom( x, z ) {
		const s = this.app.audio; if ( ! s?.ctx || ! s.near || s.ctx.state !== 'running' ) return;
		const c = s.ctx, now = c.currentTime, distance = Math.hypot( x - this.app.camera.position.x, z - this.app.camera.position.z );
		const source = c.createOscillator(), gain = c.createGain(); source.type = 'sine';
		source.frequency.setValueAtTime( 95, now ); source.frequency.exponentialRampToValueAtTime( 24, now + 1.1 );
		gain.gain.setValueAtTime( 0.0001, now ); gain.gain.exponentialRampToValueAtTime( 0.16 / ( 1 + distance / 120 ), now + 0.03 );
		gain.gain.exponentialRampToValueAtTime( 0.0001, now + 1.8 ); source.connect( gain ).connect( s.near ); source.start(); source.stop( now + 1.9 );
		source.onended = () => { source.disconnect(); gain.disconnect(); };
	}
}

// Sample the same 9.6 m cells as ShallowSea. Keep the lattice in world XZ
// so it stays still when the independent short-wave surface moves beneath it.
const GRID = /* wgsl */`
fn seaGridLines( cell: vec2f, footprint: vec2f, stride: f32 ) -> vec2f {
	let d = abs( fract( cell / stride + .5 ) - .5 ) * stride / footprint;
	let fade = vec2f( 1. ) - smoothstep( vec2f( .10 ), vec2f( .30 ), footprint / stride );
	let ink = ( vec2f( 1. ) - smoothstep( vec2f( .04 ), vec2f( .93 ), d ) ) * fade;
	let rim = ( vec2f( 1. ) - smoothstep( vec2f( .65 ), vec2f( 1.57 ), d ) ) * fade;
	return vec2f( max( ink.x, ink.y ), max( rim.x, rim.y ) );
}

fn extremeSeaGrid( water: vec3f, xz: vec2f ) -> vec3f {
	if ( extremeSeaP.grid < .5 ) { return water; }
	let n = f32( extremeSeaP.res );
	let cell = ( xz - extremeSeaP.min ) * ( n / extremeSeaP.size );
	let dx = dpdx( cell );
	let dy = dpdy( cell );
	if ( any( cell < vec2f( 0. ) ) || any( cell >= vec2f( n ) ) ) { return water; }
	let footprint = max( sqrt( dx * dx + dy * dy ), vec2f( 1e-6 ) );
	// As rows become finer than a pixel, keep only every third or ninth
	// boundary. The distance calculation stays continuous across cell edges.
	let lines = max( seaGridLines( cell, footprint, 1. ) * .29,
		max( seaGridLines( cell, footprint, 3. ) * .43, seaGridLines( cell, footprint, 9. ) * .59 ) );
	let light = mix( 1., .16, frame.night );
	let petrol = vec3f( .005, .028, .036 ) * light;
	let rim = mix( water, petrol, lines.y * 1.25 );
	var base = mix( rim, vec3f( .115, .91, .77 ) * light, lines.x );
	// Outline the precise cell shown in this keeper's speed readout.
	if ( all( floor( cell ) == extremeSeaP.probe ) ) {
		let edge = ( vec2f( .5 ) - abs( fract( cell ) - .5 ) ) / footprint;
		let border = 1. - smoothstep( .65, 1.6, min( edge.x, edge.y ) );
		base = mix( base, vec3f( 1.8, 1.45, .68 ) * light, .075 + .89 * border );
	}
	// The storage buffer still holds the previous flood after a reset.
	if ( extremeSeaP.enabled < .5 ) { return base; }

	// An odd stride always selects a real cell center. Read its depth and
	// velocity directly instead of interpolating across land or opposing flows.
	let span = 1. / max( footprint.x, footprint.y );
	let stride = select( select( 9., 3., span > 6.5 ), 1., span > 19.5 );
	let center = ( floor( cell / stride ) + .5 ) * stride;
	if ( any( center >= vec2f( n ) ) || span * stride < 6. ) { return base; }
	let index = vec2u( center );
	// Nested samples keep the coarser arrows in place while new ones fade in.
	let major = all( index % 9u == vec2u( 4u ) );
	let gap = span * select( select( 1., 3., all( index % 3u == vec2u( 1u ) ) ), 9., major );
	let opacity = select( smoothstep( 19.5, 31., gap ), smoothstep( 6., 12., gap ), major );
	let state = extremeSeaField[ index.y * extremeSeaP.res + index.x ];
	let speed = length( state.yz );
	if ( state.w <= .005 || speed < .15 ) { return base; }

	// Invert the local pixel-to-cell mapping. Flow follows the visible slope
	// of the water, while the arrowhead and strokes keep their screen widths.
	let det = dx.x * dy.y - dy.x * dx.y;
	if ( abs( det ) < 1e-10 ) { return base; }
	let project = mat2x2f( dy.y, -dx.y, -dy.x, dx.x ) * ( 1. / det );
	let offset = project * ( cell - center );
	let dir = normalize( project * state.yz );
	let p = vec2f( dot( offset, dir ), abs( dot( offset, vec2f( -dir.y, dir.x ) ) ) );
	let radius = min( gap * .28, 8.25 );
	let shaft = length( p - vec2f( clamp( p.x, -radius, radius ), 0. ) );
	let tip = p - vec2f( radius, 0. );
	let wing = radius * vec2f( -.72, .57 );
	let head = length( tip - wing * sat( dot( tip, wing ) / dot( wing, wing ) ) );
	let d = min( shaft, head ) - clamp( .115 * radius, .65, 1.38 );
	let strength = smoothstep( .15, .9, speed ) * opacity;
	let ink = mix( vec3f( .28, 1.66, 1.36 ), vec3f( 2.2, 1.06, .17 ), smoothstep( 6., 12., speed ) ) * light;
	let shadow = mix( base, petrol, .90 * strength * ( 1. - smoothstep( .18, 1.38, d ) ) );
	return mix( shadow, ink, strength * ( 1. - smoothstep( -.56, .56, d ) ) );
}`;
