import { Vector3 } from '../../engine/index.js';
import { projectGuidance } from '../../story/Guidance.js';
import { route, stops } from './Stops.js';
import { Trail } from './Trail.js';

const numeral = n => String( n ).padStart( 2, '0' );
const ink = {
	cargo: 'M4 10 16 4 28 10 16 16ZM4 10v13l12 6 12-6V10M16 16v13M10 7l12 6v6',
	wood: 'M4 4H28V28H4ZM4 12h24M4 20h24M12 4v24M20 4v24',
	air: 'M3 12h18a4 4 0 1 0-4-4M8 17h17a3 3 0 0 0 3-3M3 22h13a3 3 0 1 1-3 3',
	sound: 'M4 14v4M9 10v12M14 4v24M19 8v16M24 12v8M29 15v2',
	avatar: 'M16 9a3 3 0 1 0 0-6 3 3 0 1 0 0 6ZM16 9v10M4 10l12 3 12-3M10 29l6-10 6 10',
	tsunami: 'M2 22C9 21 8 5 21 5Q28 5 30 12C22 8 17 16 23 20Q26 22 30 21M2 26q4 3 9 0t9 0t10 0M5 18q3-8 8-12',
};
const label = ( el, value ) => { if ( el.textContent !== value ) el.textContent = value; };

export class TourPanel {
	constructor( tour ) {
		this.tour = tour;
		this.target = new Vector3();
		const create = ( tag, name, html ) => {
			const el = document.createElement( tag );
			el.className = name;
			el.hidden = true;
			el.innerHTML = html;
			document.body.append( el );
			return el;
		};
		const root = this.root = create( 'aside', 'dev-tour', `
			<header>
				<button data-tour="fold" title="Fold field notes (G)" aria-expanded="true">
					<svg viewBox="0 0 32 32" aria-hidden="true"><path/></svg>
					<span><small></small><strong></strong></span><b>−</b>
				</button>
				<button data-tour="exit" title="Leave tour" aria-label="Leave tour">×</button>
			</header>
			<section>
				<div class="tour-route"><span></span><select data-tour="route" aria-label="Go to tour stop"></select></div>
				<div class="tour-tabs" aria-hidden="true"></div>
				<div class="tour-heading"><p class="tour-intro"></p>
					<button data-tour="grid" hidden aria-pressed="false" title="Show the solver cells and their currents for both keepers">Flow grid</button>
					<button data-tour="angle" hidden>Closer view</button>
				</div>
				<canvas class="tour-profile" hidden role="img" aria-label="West Landing cross-section with sea height, seabed and current direction"></canvas>
				<div class="tour-grid-key" hidden><span>9.6 m cells · Gold is faster</span>
					<button data-tour="cells" title="Look straight down at individual currents">Cell view</button>
				</div>
				<div class="tour-modes"></div>
				<p class="tour-hint" aria-live="polite"></p>
				<div class="tour-reading"></div>
				<details><summary>Guide notes</summary><p></p></details>
				<div class="tour-arrival">
					<label><input type="checkbox" data-tour="travel"> Travel with tour</label>
					<button data-tour="visit">Return to stop</button>
				</div>
				<div class="tour-actions">
					<button data-tour="back">← Back</button>
					<button data-tour="mark" title="Place a meeting point here (Z)">Mark here</button>
					<button data-tour="next">Next →</button>
				</div>
				<footer></footer>
			</section>` );
		root.setAttribute( 'aria-label', 'Developer tour' );
		this.invite = create( 'aside', 'tour-invite', `
			<strong>Join the developer tour?</strong>
			<p>Your friend can guide you through six stops. Both of you can change the demos, including the test bell and tsunami. Your microphone stays under your control.</p>
			<label><input type="checkbox" checked> Take me to each stop</label>
			<div><button data-tour="skip">Stay here</button><button data-tour="join">Join tour</button></div>
			<small>Esc releases the mouse</small>` );
		this.pin = create( 'div', 'tour-pin', '<i></i><span></span>' );
		const get = selector => root.querySelector( selector );
		const c = this.c = Object.fromEntries( [ ...root.querySelectorAll( '[data-tour]' ) ].map( e => [ e.dataset.tour, e ] ) );
		this.reading = get( '.tour-reading' );
		this.modes = get( '.tour-modes' );
		this.hint = get( '.tour-hint' );
		this.modeButtons = new Map();
		for ( const [ index, key ] of route.entries() ) {
			c.route.add( new Option( numeral( index + 1 ) + '  ' + stops[ key ].place, key ) );
			get( '.tour-tabs' ).append( document.createElement( 'i' ) );
		}
		this.invite.querySelector( '[data-tour=join]' ).onclick = () => {
			tour.travel = this.invite.querySelector( 'input' ).checked;
			tour.join();
		};
		this.invite.querySelector( '[data-tour=skip]' ).onclick = () => { this.invite.hidden = true; };
		c.route.onchange = () => { tour.go( c.route.value ); c.route.blur(); };
		c.back.onclick = () => tour.go( route[ route.indexOf( tour.stop ) - 1 ] );
		c.next.onclick = () => {
			if ( tour.walking ) return tour.discover( 'trail' );
			const next = route[ route.indexOf( tour.stop ) + 1 ];
			if ( next ) tour.go( next );
			else tour.exit();
		};
		c.travel.onchange = () => { tour.travel = c.travel.checked; c.travel.blur(); };
		c.visit.onclick = () => { if ( tour.failed ) tour.enter( tour.stop, tour.mode ); else tour.visit(); };
		c.angle.onclick = () => tour.visit( ! tour.closeView );
		c.grid.onclick = () => tour.setGrid( ! tour.grid );
		c.cells.onclick = () => tour.visit( 'cells' );
		c.mark.onclick = () => tour.pin();
		c.exit.onclick = () => tour.exit();
		c.fold.onclick = () => this.fold( ! this.folded );
		root.addEventListener( 'click', e => e.target.closest( 'button' )?.blur() );
		root.addEventListener( 'keydown', e => {
			if ( e.target.matches( 'select, input' ) || e.code === 'Space' || e.code === 'Enter' ) e.stopPropagation();
		} );
		window.addEventListener( 'keydown', e => {
			if ( ! tour.active || e.repeat || e.ctrlKey || e.altKey || e.metaKey || [ 'INPUT', 'SELECT', 'TEXTAREA' ].includes( e.target.tagName ) ) return;
			if ( e.code === 'KeyG' && tour.stop !== 'trail' ) this.fold( ! this.folded );
			if ( e.code === 'KeyT' ) this.trail?.open();
			if ( e.code === 'KeyZ' && ! tour.session.guest ) tour.pin();
		} );
	}

	prompt() {
		const walking = this.tour.offer.walking;
		this.invite.querySelector( 'strong' ).textContent = walking ? 'Walk the island trail together?' : 'Join the developer tour?';
		this.invite.querySelector( 'label' ).hidden = !! walking;
		this.invite.querySelector( 'p' ).textContent = walking ?
			'Look for the brass beacons. Either keeper can open a shared demo nearby. You choose where to walk and when to use your microphone.' :
			'Your friend can guide you through six stops. Both of you can change the demos, including the test bell and tsunami. Your microphone stays under your control.';
		this.invite.querySelector( '[data-tour=join]' ).textContent = walking ? 'Join trail' : 'Join tour';
		this.invite.querySelector( 'input' ).checked = this.tour.travel;
		this.invite.hidden = false;
		this.tour.session.panel.refresh();
	}

	fold( on ) {
		this.folded = on;
		this.root.classList.toggle( 'folded', on );
		this.c.fold.setAttribute( 'aria-expanded', String( ! on ) );
		this.c.fold.querySelector( 'b' ).textContent = on ? '+' : '−';
		this.c.fold.title = ( on ? 'Open' : 'Fold' ) + ' field notes (G)';
	}

	// Frame the wide rack in the space left of the notes on arrival.
	framing() {
		if ( this.folded || this.tour.stop !== 'wood' || innerWidth <= 580 ) return;
		const camera = this.tour.session.app.camera;
		const slope = Math.tan( camera.getEffectiveFOV() * Math.PI / 360 );
		const freeWidth = this.root.getBoundingClientRect().left;
		// Allow some margin around the 2.69 m frame on narrower displays.
		const distance = 1.6 * innerHeight / ( freeWidth * slope );
		const [ , startZ, , , targetZ ] = stops.wood.view;
		return {
			back: Math.max( 0, Math.min( 2.5, distance - ( startZ - targetZ ) ) ),
			turn: Math.min( .29, Math.atan( .84 * ( innerWidth - freeWidth ) * slope / innerHeight ) ),
		};
	}

	render() {
		const { tour: t, c, root } = this, s = stops[ t.stop ], index = route.indexOf( t.stop );
		this.invite.hidden = this.pin.hidden = true;
		if ( t.walking ) {
			this.trail ??= new Trail( t, ink );
			this.trail.refresh();
			if ( t.stop === 'trail' ) {
				root.hidden = true;
				t.session.panel.collapse( true );
				return this.refresh();
			}
			this.fold( false );
		}
		if ( root.hidden ) { this.fold( false ); t.session.panel.collapse( true ); }
		root.hidden = false;
		root.dataset.stop = t.stop;
		const tsunami = t.stop === 'tsunami' && t.session.surge.available;
		c.grid.hidden = c.angle.hidden = root.querySelector( '.tour-profile' ).hidden = ! tsunami;
		c.visit.hidden = t.stop === 'tsunami' && ! tsunami;
		this.invite.hidden = true;
		root.scrollTop = 0;
		root.querySelector( 'details' ).open = false;
		root.querySelector( 'path' ).setAttribute( 'd', ink[ t.stop ] );
		root.querySelector( 'small' ).textContent = 'Field notes  /  ' + numeral( index + 1 ) + ' of ' + numeral( route.length );
		root.querySelector( 'strong' ).textContent = s.title;
		root.querySelector( '.tour-intro' ).textContent = tsunami ? 'West Landing' : s.intro;
		root.querySelector( 'details p' ).textContent = s.note;
		root.querySelector( 'summary' ).textContent = t.session.guest ? 'How it works' : 'Guide notes';
		root.querySelectorAll( '.tour-tabs i' ).forEach( ( el, i ) => el.classList.toggle( 'here', t.walking ? t.visited.has( route[ i ] ) : i <= index ) );
		c.route.value = t.stop;
		c.route.disabled = t.walking || !! t.session.guest;
		c.travel.checked = t.travel;
		c.travel.parentElement.hidden = t.walking;
		c.mark.hidden = !! t.session.guest;
		c.back.hidden = t.walking || !! t.session.guest;
		c.back.disabled = ! index;
		c.next.textContent = t.walking ? 'Back to trail' : t.session.guest ? 'Leave tour' : index === route.length - 1 ? 'Finish' : 'Next →';
		this.modes.replaceChildren();
		this.modeButtons.clear();
		for ( const [ mode, [ title ] ] of Object.entries( s.modes ) ) {
			const button = document.createElement( 'button' );
			button.dataset.mode = mode;
			button.textContent = title;
			button.onclick = () => { t.session.voice.unlock(); t.tryMode( mode ); };
			this.modes.append( button );
			this.modeButtons.set( mode, button );
		}
		this.refresh();
	}

	refresh() {
		const { tour: t, root, c } = this;
		t.session.panel.refresh();
		if ( ! t.active || t.stop === 'trail' ) return;
		const s = stops[ t.stop ];
		root.querySelector( '.tour-route span' ).textContent = t.walking ? t.visited.size + ' of 6 found' : t.session.guest ? 'Guest' :
			! t.session.connected ? 'Solo' : t.following ? 'Guiding two' : 'Invited';
		root.querySelector( 'footer' ).textContent = t.stop === 'tsunami' && t.session.surge.available ? 'F leaves flight · G folds notes' :
			t.session.guest ? 'Try any demo together · G folds notes' : 'Z marks your position · G folds notes';
		textMark( c.mark, t.mark );
		c.visit.textContent = t.failed ? 'Retry demo' : t.walking ? t.stop === 'tsunami' ? 'Fly above' : 'View demo' : 'Return to stop';
		c.grid.setAttribute( 'aria-pressed', String( t.grid ) );
		root.querySelector( '.tour-grid-key' ).hidden = c.grid.hidden || ! t.grid;
		for ( const [ mode, button ] of this.modeButtons ) {
			button.setAttribute( 'aria-pressed', String( mode === t.mode ) );
			button.disabled = ! t.demo;
		}
		this.hint.textContent = s.modes[ t.mode ][ 1 ];
		label( this.reading, t.failed ? s.title + ' failed to start. Choose Retry demo.' : t.demo?.info() || 'Preparing demo…' );
		t.demo?.display?.( this );
		this.next = 0;
	}

	update( dt ) {
		const t = this.tour, camera = t.session.app.camera;
		this.trail?.update( dt );
		const now = performance.now();
		if ( t.demo && now >= this.next ) {
			this.next = now + 150;
			label( this.reading, t.demo.info() );
			t.demo.display?.( this );
			if ( t.stop === 'cargo' ) {
				label( this.modeButtons.get( 'near' ), t.mode === 'near' ? 'Approach' : 'Reset stand' );
				label( this.modeButtons.get( 'load' ), t.demo.error ? 'Retry' : t.demo.can ? 'Show' : 'Load now' );
				this.modeButtons.get( 'hide' ).disabled = ! t.demo.can;
			}
		}
		const s = stops[ t.stop ];
		if ( t.walking && ! t.mark ) { this.pin.hidden = true; return; }
		const [ x, z, , , , , altitude ] = t.walking ? [] : t.cellView || ( t.closeView ? s.closeView : s.view );
		const target = this.target;
		if ( t.mark ) target.fromArray( t.mark );
		else if ( ( ! altitude || t.session.surge.available ) && Math.hypot( x - camera.position.x, z - camera.position.z ) > 7 ) {
			target.set( x, altitude ?? t.session.app.terrainData.heightAt( x, z ) + 1, z );
		} else { this.pin.hidden = true; return; }
		const point = projectGuidance( target, camera, innerWidth, innerHeight, { right: this.root.offsetWidth + 70, left: 74 } );
		this.pin.hidden = ! point || point.distance < 1.2;
		if ( this.pin.hidden ) return;
		this.pin.style.transform = 'translate(' + point.x + 'px,' + point.y + 'px)';
		this.pin.firstElementChild.style.transform = 'rotate(' + ( point.onScreen ? 180 : point.angle ) + 'deg)';
		label( this.pin.lastElementChild, ( t.mark ? 'Meet here' : stops[ t.stop ].place ) + ' · ' + Math.round( point.distance ) + ' m' );
	}

	hide() {
		if ( ! this.root.hidden || this.trail ) this.tour.session.panel.collapse( false );
		this.trail?.dispose();
		this.trail = null;
		this.root.hidden = this.invite.hidden = this.pin.hidden = true;
		this.tour.session.panel.refresh();
	}
}

function textMark( button, mark ) {
	button.textContent = mark ? 'Clear mark' : 'Mark here';
	button.setAttribute( 'aria-pressed', String( !! mark ) );
}
