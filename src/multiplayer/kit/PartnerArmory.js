import { Group, Mesh, SphereGeometry, CylinderGeometry, Vector3 } from '../../engine/index.js';
import { standard } from '../../materials/Materials.js';
import { loadMinigun } from '../../dev/MinigunModel.js';

const up = new Vector3( 0, 1, 0 );

// The actual trace is 180 m and buoys disappear 220 m from their owner.
// Allow for the eight metres of pose interpolation in Watch.follow().
function validGun( remote, gun, validPoint ) {
	if ( ! remote || ! gun || ! Number.isFinite( gun.spin ) || gun.spin < 0 || gun.spin > 1 ||
		! Array.isArray( gun.buoys ) || gun.buoys.length > 7 ) return false;
	const { x, y, z, yaw, pitch } = remote;
	if ( ! Number.isFinite( x ) || ! Number.isFinite( y ) || ! Number.isFinite( z ) ||
		! Number.isFinite( yaw ) || ! Number.isFinite( pitch ) || Math.abs( pitch ) > 1.58 ) return false;
	const within = ( p, range ) => validPoint( p ) && Math.hypot( p[ 0 ] - x, p[ 1 ] - y, p[ 2 ] - z ) <= range;
	if ( gun.hit != null && ! within( gun.hit, 189 ) ) return false;
	for ( const p of gun.buoys ) if ( ! within( p, 229 ) ) return false;
	return true;
}

function effect( parent, geometry, material ) {
	const mesh = new Mesh( geometry, material );
	mesh.visible = false;
	parent.add( mesh );
	return mesh;
}

// A visual replica only. The owner resolves all hits and buoy motion.
export class PartnerArmory {
	constructor( app ) {
		this.camera = app.camera;
		this.root = new Group();
		this.root.name = 'Second keeper’s equipment';
		this.group = new Group();
		this.root.add( this.group );
		app.scene.add( this.root );
		this.root.visible = this.group.visible = false;

		const fire = standard( { color: 0, emissive: 0xffad48, emissiveIntensity: 6, defines: { NO_LOCAL_LIGHTS: 1 } } );
		this.flash = effect( this.group, new SphereGeometry( 1, 8, 6 ), fire );
		this.flash.position.z = -.755;
		const beam = new CylinderGeometry( 1, 1, 1, 6 );
		this.tracers = Array.from( { length: 3 }, () => ( { mesh: effect( this.root, beam, fire ), life: 0 } ) );
		const sphere = new SphereGeometry( .34, 18, 12 );
		const stripe = standard( {
			name: 'Partner practice buoys', color: 0xe86c1b, roughness: .6,
			surface: 's.albedo = mix( s.albedo, vec3f( .88, .82, .65 ), step( .72, fract( in.uv.y * 5.0 ) ) );',
		} );
		this.buoys = Array.from( { length: 7 }, () => {
			const mesh = effect( this.root, sphere, stripe );
			mesh.castShadow = true;
			return mesh;
		} );
		this.position = new Vector3();
		this.muzzle = new Vector3();
		this.delta = new Vector3();
		this.next = this.flashLife = this.retry = 0;
	}

	async load() {
		try {
			const model = await loadMinigun();
			if ( this.disposed ) return;
			this.model = model;
			this.group.add( model.group );
		} catch {
			this.loading = null;
			this.retry = 5;
		}
	}

	clear() {
		this.root.visible = this.group.visible = this.flash.visible = false;
		this.lastHit = null;
		this.flashLife = 0;
		for ( const buoy of this.buoys ) buoy.visible = false;
		for ( const t of this.tracers ) { t.life = 0; t.mesh.visible = false; }
	}

	update( dt, remote, gun, validPoint ) {
		if ( this.disposed ) return;
		if ( ! validGun( remote, gun, validPoint ) ) {
			if ( this.root.visible ) this.clear();
			return;
		}
		this.retry -= dt;
		if ( ! this.loading && this.retry <= 0 ) this.loading = this.load();
		this.root.visible = true;
		const { x, y, z, yaw, pitch } = remote;
		const aim = Math.max( -.46, Math.min( .75, pitch ) );
		this.group.visible = this.camera.position.distanceTo( remote ) >= .36;
		this.group.rotation.set( aim, yaw, 0, 'YXZ' );
		this.group.position.set( .05, -.28, -.47 ).applyQuaternion( this.group.quaternion ).add( remote );
		this.group.position.y -= .25;
		this.group.rotation.set( pitch, yaw, 0, 'YXZ' );
		if ( this.model ) this.model.barrels.rotation.z -= gun.spin * dt * 90;

		const blend = 1 - Math.exp( -22 * dt );
		for ( const [ i, mesh ] of this.buoys.entries() ) {
			const p = gun.buoys[ i ];
			if ( ! p ) { mesh.visible = false; continue; }
			this.position.fromArray( p );
			if ( ! mesh.visible || this.position.distanceToSquared( mesh.position ) > 1 ) {
				mesh.position.copy( this.position );
				mesh.rotation.set( 0, 0, 0 );
				mesh.resetVelocity = true;
			} else {
				this.delta.subVectors( this.position, mesh.position ).multiplyScalar( blend );
				mesh.position.add( this.delta );
				mesh.rotation.x += this.delta.z;
				mesh.rotation.z -= this.delta.x;
			}
			mesh.visible = true;
		}

		// The same snapshot is sampled for several display frames. Spawn
		// at most one tracer per fresh endpoint, even on a high-refresh panel.
		const hit = gun.spin >= .8 ? gun.hit : null;
		this.flashLife -= dt;
		if ( hit && hit !== this.lastHit ) {
			this.flashLife = .085;
			this.muzzle.copy( this.flash.position ).applyQuaternion( this.group.quaternion ).add( this.group.position );
			this.position.fromArray( hit );
			const start = this.position.distanceTo( remote ) < 1.2 ? remote : this.muzzle;
			const length = this.delta.subVectors( this.position, start ).length();
			if ( length > .001 ) {
				const t = this.tracers[ this.next ++ % this.tracers.length ];
				t.life = .065;
				t.mesh.position.copy( start ).addScaledVector( this.delta, .5 );
				t.mesh.quaternion.setFromUnitVectors( up, this.delta.normalize() );
				t.mesh.scale.set( .009, length, .009 );
				t.mesh.resetVelocity = true;
			}
		}
		this.lastHit = hit;
		this.flash.visible = !! hit && this.flashLife > 0 && this.group.visible;
		this.flash.rotation.z += 77 * dt;
		this.flash.scale.set( .06 + .023 * Math.sin( this.flash.rotation.z ), .05, .15 );
		for ( const t of this.tracers ) {
			t.mesh.visible = t.life > 0;
			t.life -= dt;
		}
	}

	dispose() {
		this.disposed = true;
		this.root.removeFromParent();
		// The loaded model shares materials and geometry with DevArmory.
		this.root.traverse( o => { if ( o.isMesh ) o.dispose(); } );
		this.flash.geometry.dispose();
		this.tracers[ 0 ].mesh.geometry.dispose();
		this.buoys[ 0 ].geometry.dispose();
		for ( const material of [ this.flash.material, this.buoys[ 0 ].material ] ) {
			material.dispose();
			material.uniformBlock.buffer?.destroy();
		}
	}
}
