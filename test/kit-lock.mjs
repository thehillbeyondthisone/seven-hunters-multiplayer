import assert from 'node:assert/strict';
import { Wards } from '../src/multiplayer/kit/ChestLock.js';

const wards = new Wards();
assert.equal( wards.count, 0 );
assert.equal( wards.set(), false );
for ( const turns of [ 2, -1, 3 ] ) {
	const before = wards.count;
	assert.equal( wards.selected, before );
	for ( let i = 0; i < Math.abs( turns ); i ++ ) {
		assert.equal( wards.set(), false, 'A missed pick keeps earlier wards' );
		assert.equal( wards.count, before );
		wards.turn( Math.sign( turns ) );
	}
	assert.equal( wards.offset, 0 );
	assert.equal( wards.set(), true );
	assert.equal( wards.count, before + 1 );
}
assert.ok( wards.done );
assert.equal( wards.set(), false, 'The final ward can only be set once' );

// A fresh puzzle accepts any order and either direction, even after full turns.
const other = new Wards();
other.cycle( -1 );
assert.equal( other.selected, 2 );
for ( let i = 0; i < 13; i ++ ) other.turn( -1 );
assert.equal( other.steps[ 2 ], -16 );
assert.ok( other.set() );
other.select( 2 );
assert.equal( other.selected, 0, 'A secured ward cannot be turned again' );
other.cycle( -1 );
assert.equal( other.selected, 1 );
for ( let i = 0; i < 7; i ++ ) other.turn( 1 );
assert.ok( other.set() );
other.cycle( 1 );
assert.equal( other.selected, 0, 'Only the last unset ward remains selectable' );
other.turn( 1 );
other.turn( 1 );
assert.ok( other.set() && other.done );
console.log( 'Keeper’s strongbox passed' );
