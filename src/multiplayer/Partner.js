import { Euler, Matrix4, Mesh, Quaternion, Vector3 } from '../engine/index.js';
import { SkinnedModel } from '../engine/render/Skinning.js';

// The landing boat's rig faces -Z, just like Player. Scale its eye line from
// the authored 1.686 m to the walker's 1.62 m. The boots sit on the origin.
const EYE = 1.62;
const clamp = ( x, low, high ) => Math.max( low, Math.min( high, x ) );

// Express a rotation in the standing character's axes. Each limb has its own
// joint axes in the exported skin, so cache the bind transforms once.
function joint( model, name ) {
	const i = model.gltf.nodes.findIndex( n => n.name === 'Bip01 ' + name );
	const parent = new Quaternion().setFromRotationMatrix( new Matrix4().fromArray( model.world, model.parent[ i ] * 16 ) );
	const bind = parent.clone().multiply( new Quaternion().fromArray( model.rest[ i ].r ) );
	const inverse = parent.invert(), turn = new Quaternion(), angles = new Euler();
	return ( x, y = 0, z = 0 ) => {
		turn.setFromEuler( angles.set( x, y, z ) ).premultiply( inverse ).multiply( bind ).toArray( model.local[ i ].r );
	};
}

export class Partner {

	constructor( app ) {
		// Share the geometry and fabric maps already loaded for Flannan. The
		// second keeper owns a separate skeleton, joint buffer and coat tint.
		const source = app.arrival.boatman;
		const model = this.model = new SkinnedModel( source.model.gltf );
		const group = this.group = model.group;
		group.name = 'Second keeper';
		group.scale.setScalar( EYE / 1.686 );
		group.visible = false;
		this.lods = source.lods.map( ( { mesh, near, far } ) => {
			const material = mesh.material.clone();
			material.bindings.skinJoints = { storage: model.jointBuffer, access: 'read' };
			// Amber waxed canvas against dark rock, with the original woven grain.
			if ( material.name.includes( 'oilskin' ) ) material.color.setRGB( 3.8, 1.55, .26 );
			const piece = new Mesh( near, material );
			piece.castShadow = piece.receiveShadow = true;
			piece.frustumCulled = false; // the bind bounds don't follow the joints
			group.add( piece );
			return { piece, near, far };
		} );
		app.scene.add( group );
		this.camera = app.camera;
		this.far = false;
		this.pelvis = model.local[ model.gltf.nodes.findIndex( n => n.name === 'Bip01 Pelvis' ) ];
		this.spine = joint( model, 'Spine' );
		this.head = joint( model, 'Head' );
		this.jaw = joint( model, 'MJaw' );
		this.lids = model.gltf.nodes.flatMap( ( node, i ) => {
			if ( ! node.name.endsWith( 'EyeBlinkTop' ) ) return [];
			const parent = new Quaternion().setFromRotationMatrix( new Matrix4().fromArray( model.world, model.parent[ i ] * 16 ) );
			return [ { local: model.local[ i ], delta: new Vector3( 0, -.009, 0 ).applyQuaternion( parent.invert() ).toArray() } ];
		} );
		this.limbs = [ -1, 1 ].map( side => {
			const rotate = name => joint( model, ( side < 0 ? 'L ' : 'R ' ) + name );
			return { side, hip: rotate( 'Thigh' ), knee: rotate( 'Calf' ), ankle: rotate( 'Foot' ),
				shoulder: rotate( 'UpperArm' ), elbow: rotate( 'Forearm' ) };
		} );
		this.lastEye = new Vector3();
		this.time = this.phase = this.swim = this.vx = this.vz = this.speech = 0;
		model.poseModifier = () => this.animate();
	}

	update( dt, pose, speaking = false, holding = null ) {
		this.holding = holding;
		const group = this.group;
		if ( ! pose ) {
			group.visible = false;
			return;
		}
		const { x, y, z, yaw, pitch } = pose;
		const distance = this.camera.position.distanceTo( pose );
		// Both players may arrive on the same spawn point. Never put the
		// viewer inside the other keeper's head.
		if ( distance < .36 ) {
			group.visible = false;
			return;
		}
		const reset = ! group.visible || this.lastEye.distanceTo( pose ) > 4;
		const far = distance > ( this.far ? 17 : 20 );
		if ( this.far !== far ) {
			for ( const lod of this.lods ) lod.piece.geometry = far ? lod.far : lod.near;
			this.far = far;
		}
		const swimming = pose.mode === 'swim' ? 1 : 0;
		if ( reset ) {
			for ( const { piece } of this.lods ) piece.resetVelocity = true;
			this.vx = this.vz = this.phase = 0;
			this.speech = 0;
			this.swim = swimming;
		} else if ( dt > 0 ) {
			const blend = 1 - Math.exp( -12 * dt );
			this.vx += ( ( x - this.lastEye.x ) / dt - this.vx ) * blend;
			this.vz += ( ( z - this.lastEye.z ) / dt - this.vz ) * blend;
			this.swim += ( swimming - this.swim ) * blend;
		}
		this.lastEye.set( x, y, z );
		this.time += dt;
		this.speech += ( ( speaking ? 1 : 0 ) - this.speech ) * ( 1 - Math.exp( -22 * dt ) );
		const speed = Math.hypot( this.vx, this.vz );
		this.walk = Math.min( 1, speed / 1.9 );
		this.run = clamp( ( speed - 3 ) / 3, 0, 1 );
		this.phase += dt * Math.min( 18, speed * ( 4.55 - this.run * 1.55 ) );
		const sin = Math.sin( yaw ), cos = Math.cos( yaw );
		this.forward = ( -sin * this.vx - cos * this.vz ) / Math.max( .01, speed );
		this.strafe = ( cos * this.vx - sin * this.vz ) / Math.max( .01, speed );
		this.pitch = clamp( pitch, -.75, .75 );
		const lean = this.swim * .76;
		const back = EYE * Math.sin( lean );
		const floor = ! swimming && Number.isFinite( pose.feetY ) ? pose.feetY : y - EYE;
		group.rotation.set( -lean, yaw, 0, 'YXZ' );
		group.position.set( x + sin * back, floor + EYE * ( 1 - Math.cos( lean ) ), z + cos * back );
		group.visible = true;
		this.model.update( reset ? 0 : dt );
	}

	animate() {
		const { time, swim, walk, run, phase, forward, strafe } = this;
		const gait = walk * ( 1 - swim );
		const stride = Math.cos( phase ) * gait;
		const ahead = stride * ( .33 + .09 * run ) * forward;
		// Shorten the inward half of a side step to keep the boots apart.
		const sideways = .12 * stride * strafe + .075 * Math.abs( strafe ) * gait;
		const step = Math.hypot( ahead, sideways );
		// Lower the pelvis at heel strike, when the legs reach out furthest.
		const drop = step * step / 1.5 + .015 * walk;
		this.pelvis.t[ 1 ] -= drop;
		const breath = .009 * Math.sin( 1.95 * time );
		const sway = .019 * Math.sin( 1.35 * time ) * ( 1 - walk );
		this.spine( breath - .09 * run, .1 * stride * forward, .024 * stride + sway );
		this.head( this.pitch + .42 * swim - breath - .035, -.1 * stride * forward, -.8 * sway );
		// Voice activity comes from the received audio, without sending
		// microphone metadata over the pose channel.
		this.jaw( -this.speech * ( .064 + .033 * Math.sin( time * 27 ) + .022 * Math.sin( time * 43 ) ) );
		const blink = Math.max( 0, 1 - Math.abs( time % 4.7 - 2.4 ) / .105 );
		for ( const { local, delta } of this.lids ) {
			for ( let i = 0; i < 3; i ++ ) local.t[ i ] += delta[ i ] * blink;
		}
		for ( const limb of this.limbs ) {
			const side = limb.side;
			const swing = Math.max( 0, -side * Math.sin( phase ) ) * walk;
			const height = .794 - drop - swing * ( .105 + .09 * run );
			const bend = Math.acos( Math.min( 1, Math.hypot( height, step ) / .795 ) );
			const pitch = Math.atan2( ahead * side, height );
			const roll = Math.atan2( sideways * side, height );
			const kick = swim * side * Math.sin( time * 5 );
			const knee = bend - .055; // the resting knee already bends slightly
			limb.hip( pitch + knee + .2 * kick, 0, roll );
			limb.knee( -2 * knee - .28 * swim );
			limb.ankle( knee - pitch - swing * .2, 0, -roll );
			// Drop the arms out of the bind pose. Counter-swing on land, scull
			// with both hands while treading water.
			if ( this.holding === 'laser' && side > 0 && swim < .5 ) {
				limb.shoulder( 1.24 + this.pitch, 0, -.77 );
				limb.elbow( .32 );
				continue;
			}
			if ( this.holding === 'gun' && swim < .5 ) {
				// Bend the right elbow into the grip, reach farther with the
				// left and pitch both arms around the shoulder line.
				const aim = Math.max( -.46, this.pitch );
				limb.shoulder( ( side > 0 ? .39 : .89 ) + aim, side > 0 ? .7 : -.61, -side );
				limb.elbow( side > 0 ? 1.33 : .5 );
				continue;
			}
			limb.shoulder( -.14 - side * stride * forward * ( .36 + .16 * run ) + .8 * swim,
				0, side * ( -.61 + swim * ( .73 + .35 * Math.sin( time * 3 ) ) ) );
			limb.elbow( .12 + side * sway + .36 * run + .25 * swim );
		}
	}

	dispose() {
		this.group.removeFromParent();
		for ( const { piece } of this.lods ) {
			piece.material.dispose();
			piece.material.uniformBlock.buffer?.destroy();
			piece.dispose();
		}
		this.model.dispose();
	}

}
