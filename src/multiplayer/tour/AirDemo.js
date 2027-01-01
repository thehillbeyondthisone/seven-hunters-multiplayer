import { PlaneGeometry, Mesh, Vector3, InstancedBufferAttribute } from '../../engine/index.js';
import { Material, commonModule, LAYERS, G } from '../../engine/webgpu.js';
import { hazeDensityForVisibility } from '../../post/AirHaze.js';
import { hazeTransmittance } from '../../station/Beams.js';

const lamp = new Vector3( 0, 101, 0 );
const count = 24;

// A short-lived parcel of mist leaves the mouth in world coordinates. It
// slows, rises and moves downwind even when the keeper turns or walks away.
class Breath {
	constructor( scene ) {
		this.puffs = Array.from( { length: count }, () => ( { age: 2, p: new Vector3(), v: new Vector3() } ) );
		const geometry = new PlaneGeometry( 1, 1 );
		geometry.instanceCount = count;
		this.data = new InstancedBufferAttribute( new Float32Array( count * 4 ), 4 );
		geometry.setAttribute( 'plume', this.data );
		const material = new Material( {
			name: 'Cold breath', modules: [ commonModule ], lit: false, transparent: true, side: 'double',
			blending: 'premultiplied', depthWrite: false, velocityWeight: 0, underwaterLighting: 'none',
			attributes: { plume: 'vec4f' }, varyings: { puff: 'vec4f' },
			vertex: `
				let age = v.plume.w;
				let q = ( v.uv - .5 ) * 2.;
				let r = .048 + .17 * age;
				v.useWorld = true;
				v.worldPos = v.plume.xyz + r * ( frame.invView[0].xyz * q.x + frame.invView[1].xyz * q.y );
				v.prevWorldPos = v.worldPos;
				v.worldNormal = frame.invView[2].xyz;
				o.puff = vec4f( q, age, f32( v.instance ) );
			`,
			surface: `
				let p = in.vs.puff;
				let density = 1. - smoothstep( .01, .94, dot( p.xy, p.xy ) );
				let noise = perlin3( vec3f( p.xy * 2.7, p.w + p.z * .85 ) );
				let fade = smoothstep( 0., .2, p.z ) * ( 1. - smoothstep( .31, 1.55, p.z ) );
				s.alpha = density * fade * max( 0., .11 + noise * .12 );
				s.albedo = ( frame.skyIrradiance * vec3f( .85, .94, 1. ) + vec3f( .03 ) ) * s.alpha;
			`, output: 'r.color = vec4f( s.albedo, s.alpha );',
		} );
		this.mesh = new Mesh( geometry, material );
		this.mesh.frustumCulled = this.mesh.castShadow = false;
		this.mesh.layers.set( LAYERS.TRANSPARENT );
		this.mesh.renderOrder = 24;
		this.time = 0;
		scene.add( this.mesh );
	}

	update( dt, session ) {
		const { app, remote } = session, eye = app.camera.position, view = app.freeCam ? app.fly : app.player;
		for ( let i = 0; i < count; i ++ ) {
			const puff = this.puffs[ i ], { p, v } = puff;
			const pose = i >= 12 ? remote : view, origin = i >= 12 ? remote : eye;
			const seed = i * 2.4;
			const t = ( this.time - i * .07 + 3.45 ) % 3.45;
			if ( pose && origin.y > ( app.cameraWaterHeight ?? 0 ) + .25 && t < dt ) {
				const yaw = pose.yaw + .1 * Math.sin( seed );
				puff.age = 0;
				p.set( origin.x - .13 * Math.sin( yaw ), origin.y - .115, origin.z - .13 * Math.cos( yaw ) );
				v.set( -Math.sin( yaw ), Math.sin( pose.pitch ) * .66 - .05 + .13 * Math.cos( seed ), -Math.cos( yaw ) );
			}
			puff.age += dt;
			if ( puff.age < 1.55 ) {
				v.multiplyScalar( Math.exp( -1.9 * dt ) );
				p.addScaledVector( v, dt );
				const drift = dt * puff.age * Math.min( .72, .05 * G.windSpeed.value );
				p.x += drift * G.windDir.value.x;
				p.z += drift * G.windDir.value.y;
				p.y += dt * ( .087 + .036 * Math.sin( seed ) );
				this.data.setXYZW( i, p.x, p.y, p.z, puff.age );
			} else this.data.setXYZW( i, 0, -1000, 0, 2 );
		}
		this.time += dt;
		this.data.needsUpdate = true;
	}

	dispose() {
		this.mesh.removeFromParent();
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.mesh.dispose();
	}
}

export class AirDemo {
	constructor( session ) {
		this.session = session;
		const { haze, seaWeather } = session.app;
		this.shafts = haze?.shafts.value;
		this.vis = seaWeather.state.vis;
	}

	set( mode ) {
		this.mode = mode;
		const cold = mode === 'cold' || mode === 'both';
		if ( ! cold ) { this.breath?.dispose(); this.breath = null; }
		else this.breath ??= new Breath( this.session.app.scene );
	}

	// Called after ordinary weather writes its values. Only this viewer's
	// haze and light change, leaving the shared weather controller intact.
	update( dt ) {
		const { app } = this.session, { haze, atmosphere, clouds } = app;
		this.breath?.update( dt, this.session );
		if ( ! haze ) return;
		const fog = this.mode === 'fog' || this.mode === 'both';
		const target = fog ? .065 : 55;
		this.vis = Math.exp( Math.log( target ) + Math.log( this.vis / target ) * Math.exp( -dt * 3.5 ) );
		const veil = Math.max( 0, Math.min( 1, Math.log( 2 / this.vis ) / Math.log( 2 / .065 ) ) );
		haze.density.value = hazeDensityForVisibility( this.vis );
		haze.shafts.value = this.shafts * ( 1 - veil );
		atmosphere.overcast.value = veil;
		if ( clouds ) clouds.coverage.value = .43 + .54 * veil;
	}

	info() {
		const { haze, camera } = this.session.app;
		if ( ! haze ) return 'Haze disabled in this view';
		const transmission = hazeTransmittance( camera.position, lamp, haze.density.value );
		return ( this.vis >= 1 ? this.vis.toFixed( 1 ) + ' km' : Math.round( this.vis * 1000 ) + ' m' ) +
			' visibility at sea level · ≈' + Math.round( transmission * 100 ) + '% of lamp light transmitted';
	}

	dispose() {
		this.breath?.dispose();
		const { haze, seaWeather } = this.session.app;
		if ( haze ) haze.shafts.value = this.shafts;
		seaWeather.update( 0 );
	}
}
