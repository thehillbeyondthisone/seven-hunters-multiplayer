import { Mesh, Group, CylinderGeometry, BufferGeometry, BufferAttribute } from '../../engine/index.js';
import { Material, Texture, GPU, generateMipmaps, parseGLB, decodeImage } from '../../engine/webgpu.js';

// This single-mesh atlas is separate from the normal island bundle. The
// plinth can be drawn without fetching the model or decoding its three maps.
export const canURL = './asset-review/assets/oil-can-atlas.glb';

export async function unpackCan( bytes ) {
	const g = parseGLB( bytes );
	const [ p ] = g.meshes[ 0 ], m = g.materials[ p.material ], paint = m.pbrMetallicRoughness;
	const maps = await Promise.all( [ paint.baseColorTexture, paint.metallicRoughnessTexture, m.normalTexture ].map( slot => {
		const image = g.images[ g.textures[ slot.index ].source ];
		return decodeImage( image.bytes, image.mimeType );
	} ) );
	return { maps, primitive: p };
}

function makeCan( { maps, primitive: p }, textures ) {
	const [ canColor, canORM, canNormal ] = maps.map( ( { width, height, data }, i ) => {
		const tex = new Texture( { label: 'oil can ' + i, width, height, data, format: i ? 'rgba8unorm' : 'rgba8unorm-srgb',
			mips: true, usage: [ 'sample', 'copyDst' ], sampler: 'anisoRepeat' } );
		textures.push( tex );
		generateMipmaps( tex );
		return tex;
	} );
	const geo = new BufferGeometry();
	for ( const [ name, attr ] of [ [ 'position', 'POSITION' ], [ 'normal', 'NORMAL' ], [ 'uv', 'TEXCOORD_0' ] ] ) {
		const a = p.attributes[ attr ];
		geo.setAttribute( name, new BufferAttribute( a.array, a.itemSize ) );
	}
	geo.setIndex( new BufferAttribute( p.indices, 1 ) );
	geo.computeBoundingSphere();
	const material = new Material( {
		name: 'Keeper’s oil can', side: 'double', textures: { canColor, canORM, canNormal },
		surface: `
			let orm = textureSample( canORM, smpAnisoRepeat, in.uv );
			s.albedo = textureSample( canColor, smpAnisoRepeat, in.uv ).rgb;
			s.ao = orm.r;
			s.roughness = orm.g;
			s.metalness = orm.b;
			let n = textureSample( canNormal, smpAnisoRepeat, in.uv ).xyz * 2. - 1.;
			s.normal = perturbNormalByMap( in.P, in.N, in.uv, normalize( n ) );
		`,
	} );
	const can = new Mesh( geo, material );
	can.castShadow = can.receiveShadow = true;
	can.scale.setScalar( 3.6 );
	can.position.y = .91;
	can.rotation.y = -.45;
	return can;
}

export class CargoDemo {
	constructor( session ) {
		this.session = session;
		this.textures = [];
		this.group = new Group();
		this.group.position.set( 9.25, 80.6, 1.55 );
		// Iron drum and turned brass edges.
		for ( const [ r, h, y, color ] of [ [ .68, .93, .45, 0x27404a ], [ .70, .08, .08, 0xa8773d ],
			[ .70, .06, .9, 0xc69f55 ], [ .64, .02, .93, 0x3f3023 ] ] ) {
			const part = new Mesh( new CylinderGeometry( r, r, h, 48 ), new Material( { color, metalness: .38, roughness: .42 } ) );
			part.position.y = y;
			part.castShadow = part.receiveShadow = true;
			this.group.add( part );
		}
		session.app.scene.add( this.group );
	}

	set( mode ) {
		this.mode = mode;
		this.reuse = !! this.can;
		if ( this.can ) this.can.visible = mode !== 'hide';
		else if ( ! this.loading && ( mode === 'load' || mode === 'spin' ) ) this.load();
	}

	async load() {
		this.error = false;
		const controller = this.loading = new AbortController();
		const start = performance.now();
		try {
			this.phase = 'Requesting oil-can-atlas.glb…';
			const response = await fetch( canURL, { signal: controller.signal } );
			if ( ! response.ok ) throw Error( response.statusText );
			const bytes = await response.arrayBuffer();
			this.phase = 'Decoding mesh and maps…';
			const decoded = await unpackCan( bytes );
			if ( controller.signal.aborted ) return;
			this.can = makeCan( decoded, this.textures );
			this.group.add( this.can );
			this.can.visible = this.mode !== 'hide';
			this.bytes = bytes.byteLength;
			this.triangles = decoded.primitive.indices.length / 3;
			this.ms = Math.round( performance.now() - start );
		} catch ( e ) {
			if ( ! controller.signal.aborted ) this.error = true;
		} finally { this.loading = null; }
	}

	update( dt ) {
		if ( this.mode === 'near' ) {
			const { x, z } = this.session.app.camera.position, p = this.group.position;
			this.distance = Math.hypot( x - p.x, z - p.z );
			if ( this.distance < 2.6 && ! this.triggered ) {
				this.triggered = true;
				this.session.tour.tryMode( 'load' );
			}
		}
		if ( this.can && this.mode === 'spin' ) this.can.rotation.y += .65 * dt;
	}

	info() {
		if ( this.error ) return 'Load failed · Select Retry';
		if ( this.loading ) return this.phase;
		if ( ! this.can ) return this.distance == null ? 'No model requested' : 'No model requested · ' + this.distance.toFixed( 1 ) + ' m from stand';
		const state = this.mode === 'hide' ? 'Hidden in memory' : this.reuse ? 'Reused · no fetch' : this.ms + ' ms to prepare';
		return Math.round( this.bytes / 1024 ) + ' KiB GLB · ' + this.triangles.toLocaleString( 'en-US' ) + ' triangles · ' + state;
	}

	dispose() {
		this.loading?.abort();
		this.group.removeFromParent();
		this.group.traverse( item => {
			if ( ! item.isMesh ) return;
			item.geometry.dispose();
			item.material.dispose();
			item.material.uniformBlock.buffer?.destroy();
			item.dispose();
		} );
		if ( this.textures.length ) GPU.onSubmit( null, () => this.textures.forEach( t => t.destroy() ) );
	}
}
