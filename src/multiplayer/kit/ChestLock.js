const names = [ 'Tide', 'Gale', 'Star' ];
const marks = [
	'<path d="M-12 3Q-8 6 -4 0T8 -5C1 -5 0 7 12 3M-12 9q3 2 6 0t6 0 6 0 6 0"/>',
	'<path d="M-11 -4H1a4 4 0 1 0-4-4M-8 1H8a3 3 0 1 0-3-3M-11 6H1a3 3 0 1 1-3 3"/>',
	'<path d="M0 -12L3 -3L12 0L3 3L0 12L-3 3L-12 0L-3 -3Z" fill="currentColor"/><path d="M6 -6l2 -2M6 6l2 2M-6 -6l-2 -2M-6 6l-2 2"/>',
];

// Keep whole revolutions so crossing north always animates one click.
export class Wards {
	steps = [ -2, 1, -3 ];
	held = [ false, false, false ];
	selected = 0;
	get count() { return this.held.filter( Boolean ).length; }
	get done() { return this.count === this.held.length; }
	get offset() { return ( this.steps[ this.selected ] % 8 + 12 ) % 8 - 4; }

	select( i ) {
		if ( this.held[ i ] === false ) this.selected = i;
	}
	cycle( direction ) {
		const n = this.held.length;
		for ( let d = 1; d < n; d ++ ) {
			const i = ( this.selected + d * direction + n ) % n;
			if ( ! this.held[ i ] ) return this.select( i );
		}
	}
	turn( direction ) {
		if ( ! this.done ) this.steps[ this.selected ] += direction;
	}
	set() {
		if ( this.done || this.offset ) return false;
		this.held[ this.selected ] = true;
		this.cycle( 1 );
		return true;
	}
}

// Match the thirty-two divisions and split brass needles on the chest's clasp.
const ticks = Array.from( { length: 32 }, ( _, i ) =>
	'<path transform="rotate(' + ( i * 11.25 ) + ')" d="' +
	( i % 4 === 0 ? 'M0 -65L3 -60L0 -52L-3 -60Z' : 'M0 -65v' + ( i % 2 ? 4 : 8 ) ) + '"/>'
).join( '' );

function dial( name, i ) {
	return `<button type="button" data-ward="${ i }">
		<span class="ward-face" aria-hidden="true">
			<svg viewBox="-80 -80 160 160">
				<g fill="currentColor" stroke="currentColor">${ ticks }</g>
				<g stroke="currentColor" stroke-width=".7" fill="none" opacity=".64">
					<circle r="50"/><circle r="67"/><circle r="70"/>
					<path d="M0 -50L19 -19L50 0L19 19L0 50L-19 19L-50 0L-19 -19Z M-35 -35H35V35H-35Z"/>
				</g>
				<g class="ward-needle">
					<path d="M0 -69L11 -23L0 44L-11 -23Z" fill="#915023" stroke="#412717" stroke-width="2"/>
					<path d="M0 -69L-11 -23L0 44Z" fill="#ffda84"/>
					<path d="M0 -69L-11 -23L0 -33Z" fill="#fff6c4"/>
					<path d="M0 -69L11 -23L0 -33Z" fill="#ecaa46"/>
				</g>
			</svg>
			<span class="ward-hub">
				<svg viewBox="-17 -17 34 34" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ marks[ i ] }</svg>
			</span>
		</span>
		<span class="ward-name">${ name }</span>
	</button>`;
}

const actions = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'prev', ArrowDown: 'next', Space: 'set', Escape: 'cancel' };

export class ChestLock {
	constructor( session, onSolve ) {
		this.app = session.app;
		this.onSolve = onSolve;
		this.active = false;
		const root = this.root = document.createElement( 'dialog' );
		root.className = 'chest-lock';
		root.setAttribute( 'aria-labelledby', 'ward-title' );
		root.innerHTML = `
			<div class="ward-progress"></div>
			<h2 id="ward-title">Keeper’s strongbox</h2>
			<div class="ward-hint" role="status"></div>
			<div class="ward-dials">${ names.map( dial ).join( '' ) }</div>
			<div class="ward-actions">
				<button data-lock="left"><span>↶</span>Left</button>
				<button data-lock="set" autofocus>Set ward</button>
				<button data-lock="right">Right<span>↷</span></button>
			</div>
			<footer>
				<span class="ward-keys"><kbd>↑ ↓</kbd> Select <kbd>← →</kbd> Turn <kbd>Space</kbd> Set</span>
				<span class="ward-touch">Tap a dial to select it</span>
				<button data-lock="cancel">Cancel <kbd>Esc</kbd></button>
			</footer>`;
		this.dials = [ ...root.querySelectorAll( '[data-ward]' ) ];
		this.progress = root.querySelector( '.ward-progress' );
		this.hint = root.querySelector( '.ward-hint' );
		this.dials.forEach( ( button, i ) => {
			button.onclick = () => { this.wards.select( i ); this.render(); };
		} );
		for ( const button of root.querySelectorAll( '[data-lock]' ) ) button.onclick = () => this.act( button.dataset.lock );
		root.oncancel = e => { e.preventDefault(); this.close(); };
		root.onclose = () => { if ( ! root.open ) this.close(); };
		this.key = e => {
			// Capture before the crew, tour and movement shortcuts. Leave native
			// Tab, Enter and browser shortcuts available inside the modal.
			e.stopImmediatePropagation();
			const action = actions[ e.code ];
			if ( ! action || e.ctrlKey || e.metaKey || e.altKey ) return;
			e.preventDefault();
			if ( ! e.repeat || action === 'left' || action === 'right' ) this.act( action );
		};
	}

	open() {
		if ( this.active ) return;
		const { input, mobile, player } = this.app;
		this.wasEnabled = input.enabled;
		input.enabled = false;
		input.reset();
		input.consumeWheel();
		mobile?.resetGestures();
		if ( player ) player.velocity.x = player.velocity.z = 0;
		if ( document.pointerLockElement ) document.exitPointerLock();
		this.active = true;
		this.wards = new Wards();
		this.render();
		window.addEventListener( 'keydown', this.key, true );
		document.body.append( this.root );
		this.root.showModal();
	}

	close() {
		if ( ! this.active ) return;
		this.active = false;
		window.removeEventListener( 'keydown', this.key, true );
		this.root.close();
		this.root.remove();
		this.app.input.reset();
		this.app.input.enabled = this.wasEnabled;
	}

	act( action ) {
		if ( ! this.active ) return;
		if ( action === 'cancel' ) return this.close();
		const { wards, app: { audio } } = this;
		let missed = false;
		if ( action === 'prev' || action === 'next' ) wards.cycle( action === 'next' ? 1 : -1 );
		else {
			if ( action === 'set' ) missed = ! wards.set();
			else wards.turn( action === 'right' ? 1 : -1 );
			const rate = missed ? .58 : action === 'set' ? .78 : wards.offset ? 1 : 1.25;
			audio?._shot?.( 'bail_click', 'ward', audio.near, action === 'set' ? -34 : -39, rate );
		}
		if ( wards.done ) {
			this.close();
			this.onSolve();
			return;
		}
		this.render( missed );
	}

	render( missed = false ) {
		const { selected, steps, held, count, offset } = this.wards;
		this.progress.textContent = count + ' of 3 wards set';
		this.dials.forEach( ( button, i ) => {
			button.disabled = held[ i ];
			button.setAttribute( 'aria-pressed', String( selected === i ) );
			button.setAttribute( 'aria-label', names[ i ] + ( held[ i ] ? ', set' : steps[ i ] % 8 ? ', turn to align' : ', aligned' ) );
			button.classList.toggle( 'aligned', steps[ i ] % 8 === 0 );
			button.style.setProperty( '--bearing', steps[ i ] * 45 + 'deg' );
		} );
		const turns = Math.abs( offset );
		this.root.classList.toggle( 'ready', ! offset );
		this.hint.classList.toggle( 'missed', missed );
		this.hint.textContent = missed
			? 'Pick slipped. Turn ' + names[ selected ] + ( offset > 0 ? ' left ' : ' right ' ) + turns + ( turns === 1 ? ' click.' : ' clicks.' )
			: ! offset ? names[ selected ] + ' is aligned. Set the ward.'
			: 'Point each gold needle at the green jewel above it.';
	}
}
