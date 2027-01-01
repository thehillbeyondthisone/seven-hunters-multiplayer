// Serve the sandbox, then run node test/multiplayer-browser.mjs [--local] [--shots].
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
