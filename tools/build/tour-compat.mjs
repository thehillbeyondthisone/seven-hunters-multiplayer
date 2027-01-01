// Temporary Pages bridge for tabs opened before demos shipped with Multiplayer.
// Keep only these two releases. Their Vite inputs use the current npm ci install.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'vite';

const releases = {
	d6790274f030db3f4c2b43ee95f0fcf6ff228176: [
		'AirDemo-DauE_Fqs', 'AvatarDemo-Byg3cY-u', 'CargoDemo-BbRVZT7s', 'MaterialDemo-Dz8_Wp1E', 'SoundDemo-B_YGQ95D',
	],
	'672dfa3a90f271bcf691ae97c8d8375b77fc5d2f': [
		'AirDemo-CvvjMUEH', 'AvatarDemo-Cx5CRTQb', 'CargoDemo-CfqKPC-7', 'MaterialDemo-DBFGKrdX', 'SoundDemo-B_YGQ95D', 'TsunamiDemo-hU0RUyGe',
	],
};

const out = resolve( process.argv[ 2 ] ?? 'dist' ), tmp = resolve( 'tmp' );
mkdirSync( join( out, 'assets' ), { recursive: true } );
mkdirSync( tmp, { recursive: true } );
// Actions checks out a single commit. Local verification needs no network.
if ( process.argv.includes( '--fetch' ) ) {
	execFileSync( 'git', [ 'fetch', '--no-tags', '--depth=1', 'origin', ...Object.keys( releases ) ], { stdio: 'inherit' } );
}
for ( const [ sha, demos ] of Object.entries( releases ) ) {
	const root = mkdtempSync( join( tmp, 'tour-compat-' ) );
	try {
		const source = execFileSync( 'git', [ 'archive', sha, '--', 'src', 'index.html', 'package.json', 'vite.config.js', 'tools/build' ],
			{ maxBuffer: 64 * 1024 * 1024 } );
		execFileSync( 'tar', [ '-xf', '-', '-C', root ], { input: source } );
		const { output } = await build( { root, publicDir: false, build: { write: false }, logLevel: 'error' } );
		const chunks = new Map( output.filter( o => o.type === 'chunk' ).map( o => [ o.fileName, o ] ) );
		const required = new Set( demos.map( name => 'assets/' + name + '.js' ) );
		let added = 0;
		for ( const file of required ) {
			const chunk = chunks.get( file );
			if ( ! chunk ) throw Error( 'Cannot reproduce legacy tour module ' + file + ' from ' + sha );
			for ( const dependency of chunk.imports ) required.add( dependency );
			const path = join( out, file );
			if ( existsSync( path ) ) continue;
			writeFileSync( path, chunk.code, { flag: 'wx' } );
			added ++;
		}
		console.log( sha.slice( 0, 7 ) + ' · verified ' + demos.length + ' tour entries, added ' + added + ' JS files' );
	} finally {
		if ( dirname( root ) === tmp ) rmSync( root, { recursive: true } );
	}
}
