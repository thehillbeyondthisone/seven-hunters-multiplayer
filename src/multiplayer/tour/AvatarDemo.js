import { Vector3 } from '../../engine/index.js';
import { STATION } from '../../world/flannan/Station.js';
import { Partner } from '../Partner.js';

const X = -10.5, Z = 14, FLOOR = STATION.yard;
const rigModes = new Set( [ 'bones', 'walk', 'swim' ] );
const INK = '#0a252cee', MINT = '#a7f5e0', GOLD = '#ffdd98';

// The silhouette changes very little at a distance. Magnify the same 15 cm
// patch of canvas in each bind mesh so the missing triangles are visible.
function oilskinPatch( geometry, label, color ) {
	const patch = document.createElement( 'canvas' );
	patch.width = 220;
	patch.height = 274;
	const ctx = patch.getContext( '2d' );
	ctx.scale( 2, 2 );
	ctx.translate( 55, 55 );
	ctx.fillStyle = INK;
	ctx.beginPath();
	ctx.arc( 0, 0, 53, 0, Math.PI * 2 );
	ctx.fill();
	ctx.strokeStyle = color;
	ctx.stroke();
	ctx.save();
	ctx.clip();
	ctx.beginPath();
	const p = geometry.attributes.position, ids = geometry.index.array;
	for ( let i = 0; i < ids.length; i += 3 ) {
		const a = ids[ i ], b = ids[ i + 1 ], c = ids[ i + 2 ];
		if ( p.getZ( a ) > -.05 || Math.hypot( p.getX( a ) - .13, p.getY( a ) - 1.29 ) > .14 ) continue;
		for ( const id of [ a, b, c ] ) {
			const x = ( .13 - p.getX( id ) ) * 700, y = ( 1.29 - p.getY( id ) ) * 700;
			if ( id === a ) ctx.moveTo( x, y );
			else ctx.lineTo( x, y );
		}
		ctx.closePath();
	}
	ctx.lineWidth = .8;
	ctx.stroke();
	ctx.restore();
	ctx.beginPath();
	ctx.roundRect( -51, 59, 102, 22, 5 );
	ctx.fill();
	ctx.textAlign = 'center';
	ctx.font = '500 12px system-ui, sans-serif';
	ctx.fillStyle = color;
	ctx.fillText( label, 0, 74 );
	return patch;
}

// Project the live joint origins, before inverse bind transforms. The same
// model.world matrices drive the skinning buffer in the game's renderer.
class RigOverlay {
	constructor( model ) {
		const canvas = this.canvas = document.createElement( 'canvas' );
		canvas.setAttribute( 'aria-hidden', 'true' );
		canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:850';
		canvas.hidden = true;
		this.ctx = canvas.getContext( '2d' );
		document.body.append( canvas );
		this.nodes = new Map();
		this.byName = {};
		for ( const i of model.skin.joints ) {
			const name = model.gltf.nodes[ i ].name.slice( 6 );
			// Dots for facial muscles, finer lines for the fingers.
			const face = /^[LRM][A-Z]/.test( name );
			const node = { offset: i * 16 + 12, world: new Vector3(), screen: new Vector3(),
				face, small: face || name.includes( 'Finger' ) };
			this.nodes.set( i, node );
			this.byName[ name ] = node;
		}
		for ( const [ i, node ] of this.nodes ) node.parent = this.nodes.get( model.parent[ i ] );
		this.a = new Vector3();
		this.b = new Vector3();
	}

	draw( actor, camera, compare = false ) {
		const { canvas, ctx } = this;
		const w = window.innerWidth, h = window.innerHeight, scale = Math.min( 1.5, window.devicePixelRatio || 1 );
		if ( canvas.width !== Math.round( w * scale ) ) canvas.width = Math.round( w * scale );
		if ( canvas.height !== Math.round( h * scale ) ) canvas.height = Math.round( h * scale );
		canvas.hidden = false;
		ctx.setTransform( scale, 0, 0, scale, 0, 0 );
		ctx.clearRect( 0, 0, w, h );
		actor.group.updateWorldMatrix( true, false );
		camera.updateWorldMatrix( true, false );
		if ( compare ) {
			const point = this.a.set( .13, 1.29, -.13 ).applyMatrix4( actor.group.matrixWorld ).project( camera );
			const x = Math.round( ( 1 + point.x ) * w / 2 ), y = Math.round( ( 1 - point.y ) * h / 2 );
			if ( point.z <= 0 || point.z >= 1 || x < 148 || x > w || y < 58 || y > h - 85 ) return;
			if ( ! this.nearPatch ) {
				const coat = actor.lods.find( l => l.piece.material.name.includes( 'oilskin' ) );
				this.nearPatch = oilskinPatch( coat.near, 'Near oilskin', MINT );
				this.farPatch = oilskinPatch( coat.far, 'Distant oilskin', GOLD );
			}
			ctx.fillStyle = INK;
			const compact = x < 312, lead = compact ? 53 : 76;
			ctx.fillRect( x - lead, y - 1, lead, 3 );
			ctx.fillStyle = GOLD;
			ctx.fillRect( x - lead, y, lead, 1 );
			ctx.beginPath();
			ctx.arc( x, y, 4, 0, Math.PI * 2 );
			ctx.fill();
			ctx.strokeStyle = INK;
			ctx.stroke();
			if ( compact ) {
				ctx.drawImage( this.nearPatch, x - 142, y + 68, 90, 112 );
				ctx.drawImage( this.farPatch, x - 142, y - 45, 90, 112 );
			} else {
				ctx.drawImage( this.nearPatch, x - 300, y - 55, 110, 137 );
				ctx.drawImage( this.farPatch, x - 184, y - 55, 110, 137 );
			}
			return;
		}
		for ( const node of this.nodes.values() ) {
			const { screen, world } = node;
			world.fromArray( actor.model.world, node.offset ).applyMatrix4( actor.group.matrixWorld );
			screen.copy( world ).project( camera );
			node.inFront = screen.z > 0 && screen.z < 1;
			screen.x = ( screen.x + 1 ) * w / 2;
			screen.y = ( 1 - screen.y ) * h / 2;
		}
		ctx.lineCap = ctx.lineJoin = 'round';
		for ( const small of [ false, true ] ) {
			ctx.beginPath();
			for ( const node of this.nodes.values() ) {
				if ( node.small !== small || node.face || ! node.inFront || ! node.parent?.inFront ) continue;
				ctx.moveTo( node.parent.screen.x, node.parent.screen.y );
				ctx.lineTo( node.screen.x, node.screen.y );
			}
			ctx.strokeStyle = INK;
			ctx.lineWidth = small ? 2.3 : 5;
			ctx.stroke();
			ctx.strokeStyle = MINT;
			ctx.lineWidth = small ? 1 : 2.2;
			ctx.stroke();
			ctx.beginPath();
			for ( const { screen, inFront, small: fine } of this.nodes.values() ) {
				if ( fine !== small || ! inFront ) continue;
				const r = small ? 1.3 : 3.7;
				ctx.moveTo( screen.x + r, screen.y );
				ctx.arc( screen.x, screen.y, r, 0, Math.PI * 2 );
			}
			ctx.strokeStyle = INK;
			ctx.lineWidth = small ? 1.5 : 3;
			ctx.stroke();
			ctx.fillStyle = small ? MINT : GOLD;
			ctx.fill();
		}
		const n = this.byName;
		this.callout( 'Elbow', n[ 'R UpperArm' ], n[ 'R Forearm' ], n[ 'R Hand' ], -16 );
		this.callout( 'Knee', n[ 'R Thigh' ], n[ 'R Calf' ], n[ 'R Foot' ], 16 );
	}

	callout( label, start, hinge, end, offset ) {
		if ( ! hinge.inFront ) return;
		// Flexion is measured in three dimensions, so it remains correct
		// from the side or when the visitor walks around the keeper.
		const upper = this.a.subVectors( hinge.world, start.world );
		const lower = this.b.subVectors( end.world, hinge.world );
		const degrees = Math.round( upper.angleTo( lower ) * 180 / Math.PI );
		const { ctx } = this, { x, y } = hinge.screen;
		const right = Math.round( x - 58 ), mid = Math.round( y + offset );
		if ( right < 108 || x > window.innerWidth || mid < 14 || mid > window.innerHeight - 14 ) return;
		ctx.beginPath();
		ctx.moveTo( x, y );
		ctx.lineTo( Math.round( x - 22 ), mid );
		ctx.lineTo( right, mid );
		ctx.strokeStyle = INK;
		ctx.lineWidth = 3;
		ctx.stroke();
		ctx.strokeStyle = GOLD;
		ctx.lineWidth = 1;
		ctx.stroke();
		ctx.fillStyle = INK;
		ctx.beginPath();
		ctx.roundRect( right - 96, mid - 12, 96, 24, 5 );
		ctx.fill();
		ctx.font = '500 12px system-ui, sans-serif';
		ctx.textBaseline = 'middle';
		ctx.textAlign = 'left';
		ctx.fillStyle = '#fff5dc';
		ctx.fillText( label, right - 87, mid );
		ctx.textAlign = 'right';
		ctx.fillStyle = GOLD;
		ctx.fillText( degrees + '°', right - 9, mid );
	}
}

export class AvatarDemo {
	constructor( session ) {
		this.camera = session.app.camera;
		// Local study only. Leave the actual partner, voice and packets alone.
		const actor = this.actor = new Partner( session.app );
		actor.group.name = 'Keeper study';
		this.overlay = new RigOverlay( actor.model );
		this.colors = actor.lods.map( lod => lod.piece.material.color.clone() );
		this.pose = { x: X, z: Z, y: FLOOR + 1.62, feetY: FLOOR, yaw: Math.PI, pitch: 0 };
		this.time = 0;
		this.set( 'skin' );
	}

	set( mode ) {
		this.mode = mode;
		this.showRig = rigModes.has( mode );
		this.overlay.canvas.hidden = ! this.showRig;
		const { actor } = this;
		if ( ! mode || mode === 'off' ) {
			actor.update( 0, null );
			return;
		}
		let vertices = 0;
		for ( const [ i, { piece, near, far } ] of actor.lods.entries() ) {
			piece.material.color.copy( this.colors[ i ] );
			if ( this.showRig ) piece.material.color.multiplyScalar( .35 );
			piece.geometry = mode === 'far' ? far : near;
			vertices += piece.geometry.attributes.position.count;
		}
		this.measurement = actor.model.joints + ' bones · ' + vertices.toLocaleString( 'en-US' ) + ' vertices';
		this.update( 0 );
	}

	update( dt ) {
		const { actor, pose, mode, camera } = this;
		if ( ! mode || mode === 'off' ) return;
		this.time += dt;
		const swim = mode === 'swim', walk = mode === 'walk';
		// Turn side-on to make the knee bend and swimming kick legible.
		const target = Math.PI - ( swim ? 1.15 : walk ? .88 : .12 );
		pose.yaw += ( target - pose.yaw ) * ( 1 - Math.exp( -6 * dt ) );
		pose.pitch = .06 * Math.sin( this.time * 1.7 );
		pose.mode = swim ? 'swim' : 'walk';
		// Advance the last sample backwards, like a treadmill. This drives
		// Partner's normal velocity estimation and gait on a fixed spot.
		const travel = walk ? dt * 1.7 : 0;
		actor.lastEye.x = X + travel * Math.sin( pose.yaw );
		actor.lastEye.z = Z + travel * Math.cos( pose.yaw );
		actor.update( dt, pose );
		// Pin the selected model resolution even during close inspection.
		for ( const { piece, near, far } of actor.lods ) piece.geometry = mode === 'far' ? far : near;
		if ( ( this.showRig || mode === 'far' ) && actor.group.visible && camera.position.distanceTo( pose ) < 8 ) {
			this.overlay.draw( actor, camera, mode === 'far' );
		} else this.overlay.canvas.hidden = true;
	}

	info() { return this.measurement; }

	dispose() {
		this.overlay.canvas.remove();
		this.actor.dispose();
	}
}
