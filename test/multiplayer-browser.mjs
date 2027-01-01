// Serve the sandbox, then run node test/multiplayer-browser.mjs [--local] [--kit] [--tour] [--crest] [--shots].
// The default uses isolated storage so the two pages must use online signalling.
// Set MULTIPLAYER_URL to test a deployed build, PLAYWRIGHT_MODULE for a custom install.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire( import.meta.url );
const runtime = join( homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node' );
const { chromium } = require( process.env.PLAYWRIGHT_MODULE || require.resolve( 'playwright', { paths: [ process.cwd(), runtime ] } ) );
const hostURL = new URL( process.env.MULTIPLAYER_URL || 'http://127.0.0.1:5220/' );
if ( ! hostURL.searchParams.has( 'scale' ) ) hostURL.searchParams.set( 'scale', '.45' );
const local = process.argv.includes( '--local' ), shots = process.argv.includes( '--shots' );
const tour = process.argv.includes( '--tour' ), canRequests = new Map();
const kit = process.argv.includes( '--kit' );
if ( kit ) hostURL.searchParams.set( 'devWeapons', '1' ); // never bypass the chest
const mode = local ? 'local' : 'online';
const output = join( 'artifacts', 'multiplayer-browser', mode );
const browser = await chromium.launch( {
	...( process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' } ),
	headless: true,
	args: [ '--enable-unsafe-webgpu', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio' ],
} );
const contextOptions = { viewport: { width: 1152, height: 704 } };
const errors = [];
const pages = new Map();
let stage;

function step( label ) {
	stage = label;
	console.log( `[${ mode }] ${ label }` );
}

async function start( context, name, url ) {
	step( `Boot ${ name }` );
	const page = await context.newPage();
	pages.set( name, page );
	if ( tour ) {
		// Simulate an old Pages tab whose separate demo URLs disappeared.
		await page.route( /\/assets\/\w+Demo-[\w-]+\.js$/, route => route.abort() );
		canRequests.set( page, 0 );
		page.on( 'request', request => {
			if ( new URL( request.url() ).pathname.endsWith( '/oil-can-atlas.glb' ) )
				canRequests.set( page, canRequests.get( page ) + 1 );
		} );
	}
	page.on( 'pageerror', error => errors.push( `${ name } ${ error.message }` ) );
	page.on( 'crash', () => errors.push( `${ name } renderer crashed` ) );
	page.on( 'console', msg => {
		const text = msg.text();
		// A redundant broker can be unavailable or closed during the handshake.
		// Both pages still have to exchange data and audio for the test to pass.
		if ( msg.type() === 'error' && /^WebSocket connection to .*\/mqtt/.test( text ) ) {
			console.warn( name, text.slice( 0, 160 ) );
			return;
		}
		if ( /Error while parsing WGSL|GPUValidationError|Uncaptured WebGPU error/i.test( text ) ||
			( msg.type() === 'error' && ! text.startsWith( 'Failed to load resource:' ) ) ) errors.push( `${ name } ${ text.slice( 0, 400 ) }` );
	} );
	await page.goto( url, { waitUntil: 'domcontentloaded', timeout: 150000 } );
	await page.locator( '.tw-start.is-on' ).waitFor( { timeout: 150000 } );
	await page.locator( '.tw-start-cta' ).click();
	await page.waitForFunction( () => !! window.__app?.multiplayer && ! document.querySelector( '.tw-start.is-on' ) );
	await page.evaluate( () => document.exitPointerLock() );
	return page;
}

async function travel( from, to, place ) {
	const position = await from.evaluate( place => {
		const app = window.__app;
		app.multiplayer.place( place );
		const { x, z } = app.player.position;
		return { x, z };
	}, place );
	await to.waitForFunction( ( { x, z } ) => {
		const remote = window.__app.multiplayer.remote;
		return remote && Math.hypot( remote.x - x, remote.z - z ) < 2;
	}, position );
	return position;
}

async function verifyVoice( page ) {
	// Chrome's fake mic emits short bursts. Check cumulative received energy
	// too, since a slow render loop can miss a burst between visual updates.
	await page.waitForFunction( async () => {
		const { voice } = window.__app.multiplayer;
		if ( ! voice.micOn || ! voice.remoteActive || ! voice.graph ) return false;
		if ( voice.speaking ) return true;
		const stats = await voice.pc.getStats();
		return [ ...stats.values() ].some( s => s.type === 'inbound-rtp' && s.kind === 'audio' && s.totalAudioEnergy > 0 );
	}, null, { polling: 150 } );
	assert.equal( await page.evaluate( () => window.__app.multiplayer.voice.graph.pan.panningModel ), 'HRTF' );
}

async function capture( suffix ) {
	await mkdir( output, { recursive: true } );
	await Promise.all( Array.from( pages, ( [ name, page ] ) => page.screenshot( {
		path: join( output, `${ name }-${ suffix }.png` ), mask: [ page.locator( '[data-crew=link]' ) ], timeout: 10000,
	} ) ) );
}

async function verifyKit( host, guest, both ) {
	const shot = async name => {
		if ( ! shots ) return;
		await host.waitForTimeout( 700 );
		await capture( 'kit-' + name );
	};
	const aim = ( page, dx, dz, pitch, yaw ) => page.evaluate( ( { dx, dz, pitch, yaw } ) => {
		const a = window.__app, s = a.multiplayer, p = s.kit.site;
		const x = p.x + dx, z = p.z + dz, y = a.terrainData.heightAt( x, z ) + .03;
		s.moveTo( x, y, z, yaw ?? Math.atan2( dx, dz ), pitch ?? Math.atan2( p.y - y - 1, Math.hypot( dx, dz ) ) );
		s.panel.collapse( true );
	}, { dx, dz, pitch, yaw } );
	step( 'Kit · gate F8 and the old devWeapons shortcut, then approach the railway chest' );
	await both( async page => {
		await page.keyboard.press( 'F8' );
		await page.waitForTimeout( 300 );
		assert.equal( await page.evaluate( () => !! window.__app.devArmory || window.__app._loadingArmory === true ), false );
	} );
	await aim( host, -1.35, -1.95 );
	await aim( guest, .25, -1.86 );
	await both( page => page.waitForFunction( () => window.__app.multiplayer.interact.current?.id === 'keeper-chest' ) );
	await shot( 'chest' );

	step( 'Kit · point at the brass box in both directions and release' );
	for ( const [ sender, receiver ] of [ [ host, guest ], [ guest, host ] ] ) {
		await sender.bringToFront();
		await sender.keyboard.press( '1' );
		await receiver.waitForFunction( () => {
			const k = window.__app.multiplayer.kit;
			return k.laser.remote.visible && k.remotePoint.distanceTo( k.at ) < 1.25;
		} );
		await shot( sender === host ? 'laser' : 'turquoise' );
		await sender.keyboard.press( '1' );
		await receiver.waitForFunction( () => ! window.__app.multiplayer.kit.laser.remote.visible );
	}

	step( 'Kit · cancel a pick, retry, solve from the guest and share the opening' );
	const modal = guest.locator( 'dialog.chest-lock[open]' );
	await guest.keyboard.press( 'e' );
	await modal.waitFor();
	await guest.locator( '[data-lock=set]' ).click();
	await guest.keyboard.press( 'Escape' );
	await modal.waitFor( { state: 'hidden' } );
	assert.ok( await guest.evaluate( () => window.__app.input.enabled && ! window.__app.multiplayer.kit.unlocked ) );
	await guest.keyboard.press( 'e' );
	await modal.waitFor();
	await shot( 'lock' );
	for ( const key of [ 'ArrowRight', 'ArrowRight', 'Space', 'ArrowLeft', 'Space', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'Space' ] )
		await guest.keyboard.press( key );
	await both( page => page.waitForFunction( () => {
		const s = window.__app.multiplayer;
		return s.kit.unlocked && s.kit.chest.open === 1 && s.kit.chest.prize.visible && s.voice.micOn && s.app.input.enabled;
	} ) );
	await shot( 'unlocked' );

	step( 'Kit · collect separately and see the other keeper fire at practice buoys' );
	await guest.keyboard.press( 'e' );
	await guest.waitForFunction( () => window.__app.devArmory?.equipped );
	await host.waitForFunction( () => window.__app.multiplayer.kit.partnerGun.model );
	assert.ok( await host.evaluate( () => ! window.__app.multiplayer.kit.claimed && ! window.__app.devArmory ) );
	await host.keyboard.press( 'e' );
	await host.waitForFunction( () => window.__app.devArmory?.equipped );
	await host.keyboard.press( 'F8' );
	await host.waitForFunction( () => ! window.__app.devArmory.equipped );
	await aim( host, 3.8, -4.3, -.12, 1.26 );
	await aim( guest, .3, -4.3, -.14, 0 );
	await guest.keyboard.press( 'r' );
	await guest.keyboard.down( 'x' );
	await host.waitForFunction( () => {
		const g = window.__app.multiplayer.kit.partnerGun;
		return g.group.visible && g.buoys.every( b => b.visible ) && g.flash.visible && g.tracers.some( t => t.mesh.visible );
	} );
	await shot( 'minigun' );
	await guest.keyboard.up( 'x' );
	assert.ok( await guest.evaluate( () => window.__app.devArmory.shots > 0 ) );
	await guest.keyboard.press( 'F8' );
	await host.waitForFunction( () => ! window.__app.multiplayer.kit.partnerGun.group.visible );

	step( 'Kit · deploy a flag and a drifting signal, then recall the flag' );
	await aim( host, 3.1, -5.3, -.04, .86 );
	await guest.keyboard.press( '2' );
	await host.waitForFunction( () => window.__app.multiplayer.kit.other.flag.visible );
	if ( shots ) await host.waitForTimeout( 1800 ); // let the cloth pipeline and temporal history settle
	await shot( 'flag' );
	await aim( host, 3.1, -5.3, .72, .16 );
	await aim( guest, .3, -4.3, .72, 0 );
	await guest.keyboard.press( '3' );
	await both( page => page.waitForFunction( () => window.__app.multiplayer.kit.signals[ 1 ].chute.visible ) );
	await shot( 'flare' );
	const [ a, b ] = await both( page => page.evaluate( () => window.__app.multiplayer.kit.signals[ 1 ].flare.position.toArray() ) );
	assert.ok( Math.hypot( ...a.map( ( v, i ) => v - b[ i ] ) ) < 2 );
	await guest.keyboard.press( '2' );
	await host.waitForFunction( () => ! window.__app.multiplayer.kit.other.flag.visible );
	await both( page => page.evaluate( () => {
		window.__app.multiplayer.place( 'west' );
		window.__app.multiplayer.panel.collapse( false );
	} ) );
	await both( verifyVoice );
}

async function verifyTour( host, guest, both ) {
	const waitBoth = ( predicate, arg ) => both( page => page.waitForFunction( predicate, arg, { timeout: 30000 } ) );
	const expectStop = ( stop, mode ) => waitBoth( ( { stop, mode } ) => {
		const t = window.__app.multiplayer.tour;
		return t.active && t.stop === stop && !! t.demo && ( ! mode || t.mode === mode );
	}, { stop, mode } );
	const select = async stop => {
		step( 'Tour · ' + stop );
		await host.locator( 'select[data-tour=route]' ).selectOption( stop );
		await expectStop( stop );
	};
	const tryMode = async ( stop, mode, page = host ) => {
		await page.locator( `.dev-tour [data-mode="${ mode }"]` ).click();
		await expectStop( stop, mode );
	};
	const shot = async name => {
		if ( ! shots ) return;
		await host.waitForTimeout( 1000 ); // Allow shader warmup and temporal effects to settle.
		await capture( 'tour-' + name );
	};
	const micIds = () => both( page => page.evaluate( () => window.__app.multiplayer.voice.track.id ) );
	const microphones = await micIds();

	step( 'Tour · wait for the guest to opt in before moving them' );
	const location = () => guest.evaluate( () => [ window.__app.player.position.x, window.__app.player.position.z ] );
	const [ x, z ] = await location();
	await host.locator( '[data-crew=tour]' ).click();
	const join = guest.locator( '[data-tour=join]' );
	await join.waitFor();
	assert.equal( await guest.evaluate( () => !! window.__app.multiplayer.tour?.active ), false );
	const [ gx, gz ] = await location();
	assert.ok( Math.hypot( gx - x, gz - z ) < 1, 'the invitation did not teleport the guest' );
	await join.click();
	await expectStop( 'cargo', 'near' );
	await both( page => page.locator( '.dev-tour' ).waitFor() );

	step( 'Tour · fetch once on demand and reuse the same oil can' );
	assert.deepEqual( [ ...canRequests.values() ], [ 0, 0 ] );
	await tryMode( 'cargo', 'load' );
	await waitBoth( () => window.__app.multiplayer.tour.demo.can?.visible );
	await shot( 'cargo' );
	const cans = new Map( await both( async page => [ page, await page.evaluateHandle( () => window.__app.multiplayer.tour.demo.can ) ] ) );
	await tryMode( 'cargo', 'hide' );
	await waitBoth( () => window.__app.multiplayer.tour.demo.can?.visible === false );
	await tryMode( 'cargo', 'load' );
	await waitBoth( () => window.__app.multiplayer.tour.demo.can?.visible );
	for ( const [ page, can ] of cans ) {
		assert.ok( await can.evaluate( mesh => mesh === window.__app.multiplayer.tour.demo.can ) );
		await can.dispose();
		assert.equal( canRequests.get( page ), 1, 'only one GLB request per player' );
	}

	await select( 'wood' );
	await shot( 'uv' );
	await tryMode( 'wood', 'normals', guest );
	await waitBoth( () => window.__app.multiplayer.tour.demo.mode === 'normals' );
	await shot( 'wood' );
	await guest.locator( '[data-tour=travel]' ).uncheck();
	const [ rackX, rackZ ] = await location();
	await select( 'air' );
	const [ stayedX, stayedZ ] = await location();
	assert.ok( Math.hypot( stayedX - rackX, stayedZ - rackZ ) < 1, 'guest can walk independently' );
	await guest.locator( '[data-tour=visit]' ).click();
	await guest.waitForFunction( () => window.__app.player.position.x < -70 );
	await guest.locator( '[data-tour=travel]' ).check();
	await shot( 'clear' );
	await tryMode( 'air', 'both' );
	await waitBoth( () => window.__app.multiplayer.tour.demo.vis < .15 );
	await shot( 'air' );

	await select( 'sound' );
	await tryMode( 'sound', 'left' );
	await waitBoth( () => window.__app.multiplayer.tour.demo.playing?.pan?.panningModel === 'HRTF' );
	await shot( 'sound' );
	await tryMode( 'sound', 'voice-center' );
	await waitBoth( () => !! window.__app.multiplayer.tour.demo.centered );
	await tryMode( 'sound', 'off' );
	await waitBoth( () => {
		const { playing, centered } = window.__app.multiplayer.tour.demo;
		return ! playing && ! centered;
	} );

	await select( 'avatar' );
	await tryMode( 'avatar', 'walk' );
	await waitBoth( () => window.__app.multiplayer.tour.demo.actor.group.visible );
	await shot( 'walk' );
	await tryMode( 'avatar', 'bones' );
	await waitBoth( () => window.__app.multiplayer.tour.demo.showRig );
	await shot( 'bones' );
	await tryMode( 'avatar', 'far' );
	await shot( 'far' );
	await host.locator( '.dev-tour summary' ).click();
	await host.keyboard.press( 'g' );
	await host.locator( '.dev-tour.folded' ).waitFor();
	await host.keyboard.press( 'z' );
	await waitBoth( () => !! window.__app.multiplayer.tour.mark );
	await host.keyboard.press( 'g' );
	await host.locator( '.dev-tour section' ).waitFor();

	await select( 'tsunami' );
	await waitBoth( () => window.__app.freeCam && window.__app.camera.position.y === 205 && ! window.__app.multiplayer.surge.active );
	await shot( 'overlook' );
	const atTick = tick => waitBoth( tick => {
		const { tour, surge } = window.__app.multiplayer;
		return surge.active && surge.tick === tick && tour.tide?.rate === 0 &&
			document.querySelector( '.tour-reading' ).textContent.includes( 'Friend ' + tick );
	}, tick );
	await tryMode( 'tsunami', 'crest' );
	await atTick( 540 );
	await shot( 'tsunami' );
	await guest.locator( '[data-tour=grid]' ).click();
	await waitBoth( () => window.__app.extremeSea.gridVisible && window.__app.multiplayer.surge.tick === 540 );
	await shot( 'grid' );
	await guest.locator( '[data-tour=cells]' ).click();
	await guest.waitForFunction( () => document.querySelector( '.tour-grid-key span' ).textContent.includes( 'm/s' ) );
	const cell = () => guest.evaluate( () => window.__app.multiplayer.tour.cellView?.slice( 0, 2 ) );
	const positionBeforeStep = await cell();
	assert.ok( positionBeforeStep );
	await shot( 'cells' );
	await tryMode( 'tsunami', 'step', guest );
	await atTick( 541 );
	assert.deepEqual( await cell(), positionBeforeStep, 'the probe stays on the same cell while stepping' );
	await guest.locator( '[data-tour=angle]' ).click();
	await guest.waitForFunction( () => window.__app.camera.position.y === 205 );
	await host.locator( '[data-tour=angle]' ).click();
	await host.waitForFunction( () => window.__app.camera.position.y === 185 );
	assert.equal( await guest.evaluate( () => window.__app.camera.position.y ), 205, 'only the local view moved' );
	await waitBoth( () => window.__app.multiplayer.voice.graph.pan.rolloffFactor === 0 );
	await tryMode( 'tsunami', 'slow' );
	await waitBoth( () => window.__app.multiplayer.tour.tide.rate === .25 && window.__app.multiplayer.surge.tick >= 549 );
	await tryMode( 'tsunami', 'play', guest );
	await waitBoth( () => window.__app.multiplayer.tour.tide.rate === 1 && window.__app.multiplayer.surge.tick >= 630 );
	await tryMode( 'tsunami', 'pause' );
	const frozen = await host.evaluate( () => window.__app.multiplayer.tour.tide.tick );
	await atTick( frozen );
	await shot( 'pause' );
	await waitBoth( () => window.__app.extremeSea.gridVisible );
	await host.locator( '[data-tour=grid]' ).click();
	await waitBoth( () => ! window.__app.extremeSea.gridVisible );
	await atTick( frozen );
	const samples = await both( page => page.evaluate( () => {
		const { multiplayer: s, extremeSea } = window.__app;
		return [ s.surge.tick, ...[ -550, -450, -350, -250, -150 ].map( x => extremeSea.sample( x, 100 ).height ) ];
	} ) );
	assert.equal( samples[ 0 ][ 0 ], frozen );
	assert.deepEqual( samples[ 0 ], samples[ 1 ], 'same water samples after a guest request and a host pause' );
	await tryMode( 'tsunami', 'reset' );
	await waitBoth( () => ! window.__app.multiplayer.surge.active && ! window.__app.extremeSea.solver );
	await tryMode( 'tsunami', 'play' );
	await waitBoth( () => window.__app.multiplayer.surge.active );
	await host.locator( '[data-tour=grid]' ).click();
	await waitBoth( () => window.__app.extremeSea.gridVisible );

	step( 'Tour · leave independently and keep both microphone tracks live' );
	await guest.locator( '[data-tour=exit]' ).click();
	await guest.waitForFunction( () => ! window.__app.multiplayer.tour?.active && ! window.__app.multiplayer.surge.active && ! window.__app.freeCam );
	assert.ok( await host.evaluate( () => window.__app.multiplayer.tour.active && window.__app.multiplayer.surge.active ) );
	await host.locator( '[data-tour=exit]' ).click();
	await waitBoth( () => ! window.__app.multiplayer.tour?.active && window.__app.multiplayer.connected &&
		! window.__app.multiplayer.surge.active && ! window.__app.freeCam && ! window.__app.extremeSea.gridVisible &&
		window.__app.multiplayer.voice.graph.pan.rolloffFactor > 0 );
	await both( verifyVoice );
	assert.deepEqual( await micIds(), microphones, 'tour did not restart either microphone' );

	step( 'Trail · find the lanterns without moving the other keeper' );
	await both( page => page.evaluate( () => window.__app.multiplayer.place( 'west' ) ) );
	await host.locator( '[data-crew=trail]' ).click();
	await join.click();
	const onTrail = () => waitBoth( () => window.__app.multiplayer.tour.stop === 'trail' &&
		window.__app.multiplayer.tour.panel.trail.beacons.lamps.length === 6 );
	await onTrail();
	await shot( 'trail' );
	const order = [ 'sound', 'tsunami', 'air', 'avatar', 'wood', 'cargo' ];
	for ( const [ i, key ] of order.entries() ) {
		step( 'Trail · ' + key );
		const finder = i % 2 ? host : guest;
		const partner = i % 2 ? guest : host;
		const position = () => partner.evaluate( () => [ window.__app.player.position.x, window.__app.player.position.z ] );
		const before = await position();
		await finder.evaluate( key => {
			const s = window.__app.multiplayer;
			const site = s.tour.panel.trail.sites.find( b => b.key === key );
			const x = site.x + 3.2 * Math.sin( site.yaw ), z = site.z + 3.2 * Math.cos( site.yaw );
			const y = s.app.terrainData.heightAt( x, z );
			s.moveTo( x, y + .05, z, site.yaw, Math.atan2( site.y - y - .53, 3.2 ) );
		}, key );
		await finder.waitForFunction( key => window.__app.multiplayer.tour.panel.trail.near?.key === key, key );
		if ( shots ) await shot( 'trail-' + key );
		if ( i % 2 ) await finder.locator( '[data-trail=open]' ).click();
		else await finder.keyboard.press( 't' );
		await expectStop( key );
		const after = await position();
		assert.ok( Math.hypot( after[ 0 ] - before[ 0 ], after[ 1 ] - before[ 1 ] ) < 1, 'opening a beacon leaves the other player in place' );
		await partner.locator( '[data-tour=next]' ).click();
		await onTrail();
	}
	await waitBoth( () => window.__app.multiplayer.tour.visited.size === 6 );
	await host.locator( '[data-trail=leave]' ).click();
	await waitBoth( () => ! window.__app.multiplayer.tour.active && ! document.querySelector( '.tour-trail' ) );
	assert.deepEqual( await micIds(), microphones );
}

try {
	const context = await browser.newContext( contextOptions );
	// Force the BroadcastChannel path when requested. Keep Vite's socket intact.
	if ( local ) await context.routeWebSocket( /^wss:.*\/mqtt$/, socket => socket.close() );
	const host = await start( context, 'host', hostURL.href );
	step( 'Create an invitation' );
	await host.locator( '[data-crew=invite]' ).click();
	await host.waitForFunction( () => !! document.querySelector( '[data-crew=link]' )?.value );
	const invite = new URL( await host.locator( '[data-crew=link]' ).inputValue() );
	assert.equal( invite.origin, hostURL.origin, 'invite stays on the sandbox origin' );
	const guest = await start( local ? context : await browser.newContext( contextOptions ), 'guest', invite.href );
	const both = fn => Promise.all( [ host, guest ].map( page => fn( page ) ) );
	step( 'Connect both keepers with microphones off' );
	await both( page => page.waitForFunction( () => {
		const room = window.__app.multiplayer;
		return room.connected && Number.isFinite( room.remote?.x );
	}, null, { timeout: 60000 } ) );
	await both( async page => assert.equal( await page.evaluate( () => window.__app.multiplayer.voice.micOn ), false ) );
	await both( async page => {
		await page.waitForFunction( () => window.__app.multiplayer.partner.group.visible );
		assert.equal( await page.evaluate( () => !! window.__app.story ), false );
	} );
	if ( shots ) await capture( 'connected' );

	step( 'Enable both mics with V and receive spatial audio in both directions' );
	for ( const page of [ host, guest ] ) {
		await page.bringToFront();
		await page.evaluate( () => document.activeElement?.blur() );
		await page.keyboard.press( 'v' );
		await page.waitForFunction( () => window.__app.multiplayer.voice.micOn );
	}
	await both( verifyVoice );
	const hostMic = await host.evaluateHandle( () => window.__app.multiplayer.voice.track );
	if ( kit ) await verifyKit( host, guest, both );
	if ( tour ) await verifyTour( host, guest, both );

	step( 'Follow both keepers from the yard to the west landing' );
	for ( const [ from, to ] of [ [ host, guest ], [ guest, host ] ] ) {
		const yard = await travel( from, to, 'yard' );
		const west = await travel( from, to, 'west' );
		assert.ok( Math.hypot( yard.x - west.x, yard.z - west.z ) > 20, 'partner moved to a different location' );
	}

	step( 'Guest requests a gale and toggles the house door' );
	await guest.evaluate( () => window.__app.multiplayer.action( 'weather', 'gale' ) );
	await both( page => page.waitForFunction( () => window.__app.multiplayer.weather === 'gale' ) );
	const old = await host.evaluate( () => window.__app.village.station.moving.doors.find( d => d.name === 'house' ).target );
	assert.ok( old === 0 || old === 1 );
	await guest.evaluate( () => window.__app.multiplayer.action( 'door', 'house' ) );
	await both( page => page.waitForFunction( target =>
		window.__app.village.station.moving.doors.find( d => d.name === 'house' ).target === target, 1 - old ) );

	step( 'Host starts and resets the shared tsunami' );
	await host.evaluate( () => window.__app.multiplayer.action( 'wave', true ) );
	await both( page => page.waitForFunction( () => {
		const surge = window.__app.multiplayer.surge;
		return surge.active && surge.tick > 0;
	} ) );
	if ( shots ) await capture( 'wave' );
	if ( process.argv.includes( '--crest' ) ) {
		step( 'Follow both water simulations through the main crest' );
		await both( page => page.waitForFunction( () => window.__app.multiplayer.surge.tick >= 610, null, { timeout: 60000 } ) );
		if ( shots ) await capture( 'crest' );
		const ticks = await Promise.all( [ host, guest ].map( page => page.evaluate( () => window.__app.multiplayer.surge.tick ) ) );
		console.log( 'Main surge ticks', ticks );
		assert.ok( Math.abs( ticks[ 0 ] - ticks[ 1 ] ) < 30, 'both solvers agree within one second' );
	}
	await host.evaluate( () => window.__app.multiplayer.action( 'wave', false ) );
	await both( page => page.waitForFunction( () => ! window.__app.multiplayer.surge.active ) );

	step( 'Guest leaves and the host releases the microphone' );
	assert.equal( await hostMic.evaluate( mic => mic.readyState ), 'live' );
	await guest.locator( '[data-crew=leave]' ).click();
	await host.waitForFunction( mic => {
		const room = window.__app.multiplayer;
		return ! room.connected && ! room.remote && ! room.voice.micOn && mic.readyState === 'ended';
	}, hostMic );
	await hostMic.dispose();
	assert.deepEqual( errors, [], 'browser errors during multiplayer session' );
	console.log( `PASS two-player sandbox (${ mode })` );
} catch ( error ) {
	console.error( `Failed during ${ stage }`, errors.slice( 0, 6 ) );
	await capture( 'failure' ).catch( () => {} );
	throw error;
} finally {
	await browser.close();
}
