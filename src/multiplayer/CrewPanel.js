import './crew.css';
import './tour/tour.css';
import './kit/chest-lock.css';
import { weatherOptions, lightOptions } from './Watch.js';

const wave = '<svg viewBox="0 0 32 20" width="25" height="16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M1 9q4 3 8 0c6-5 7-10 15-6-6-1-8 10 7 6M1 15q4 3 8 0t8 0 7 0 7 0"/></svg>';
const mic = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3"/></svg>';
const text = ( node, content ) => { if ( node.textContent !== content ) node.textContent = content; };

export class CrewPanel {
	constructor( session ) {
		const { app, key } = session, start = app.ui.ui.startEl;
		this.session = session;
		start.querySelector( '.tw-start-title' ).textContent = 'Two Keepers';
		start.querySelector( '.sh-start-place' ).textContent = 'Seven Hunters   ·   Eilean Mòr';
		start.querySelector( '.sh-start-invite' ).textContent = key ?
			'A keeper is waiting on the island. Join with your microphone off.' :
			'Go ashore and invite a friend. Explore the station together or bring the Atlantic over the cliffs.';
		start.querySelector( '.tw-start-cta span:last-child' ).textContent = key ? 'Join your friend' : 'Enter the sandbox';
		start.querySelector( '.tw-start-keys' ).textContent = app.isMobile ? 'Touch controls · Tsunamis require desktop' : 'WASD  Walk    ·    F  Fly    ·    V  Mic    ·    Esc  Cursor';

		const root = this.root = document.createElement( 'aside' );
		root.className = 'crew';
		root.setAttribute( 'aria-label', 'Two Keepers' );
		root.hidden = true;
		root.innerHTML = `
			<header>
				<button data-crew="fold" aria-expanded="true" title="Toggle island controls (B)">
					<i></i><span data-crew="count">Solo</span><span class="crew-fold">−</span>
				</button>
				<button data-crew="mic" title="Toggle microphone (V)">${ mic }<span>Mic off</span></button>
			</header>
			<div class="crew-bearing" hidden>
				<svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1 17 18 10 14 3 18Z" fill="currentColor"/></svg>
				<span></span>
			</div>
			<div class="crew-bearing crew-pointer" hidden>
				<svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M1 12 10 3 19 12 10 9Z" fill="currentColor"/><circle cx="10" cy="15" r="2.5" fill="currentColor"/></svg>
				<span></span>
			</div>
			<div class="crew-details">
				<div class="crew-notice" aria-live="polite">Explore alone or share a private invite.</div>
				<div class="crew-row">
					<button data-crew="invite" class="crew-primary">Invite a friend</button>
					<input data-crew="link" readonly aria-label="Invitation link" hidden>
					<button data-crew="copy" hidden>Copy</button>
					<button data-crew="leave" hidden>Leave</button>
				</div>
				<div class="crew-row">
					<button data-crew="tour">Guide tour</button>
					<button data-crew="trail" title="Discover six beacons together on foot">Walk trail</button>
				</div>
				<div class="crew-label">Shared weather</div>
				<div class="crew-row" data-group="weather"></div>
				<div class="crew-row" data-group="light"></div>
				<button data-crew="wave">${ wave }<span>Launch tsunami</span></button>
				<div class="crew-label">Move to</div>
				<div class="crew-row" data-group="place"></div>
				<div class="crew-label">Keeper’s kit</div>
				<div class="crew-row crew-kit">
					<button data-crew="laser" title="Toggle a shared pointer at the centre of your view"><kbd>1</kbd>Laser</button>
					<button data-crew="flag" title="Plant or retrieve your wind pennant"><kbd>2</kbd><span>Flag</span></button>
					<button data-crew="flare" title="Send a signal flare overhead"><kbd>3</kbd>Flare</button>
				</div>
				<button data-crew="chest"><svg width="14" height="16" viewBox="0 0 16 18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 8V6a4 4 0 1 1 8 0v2M8 11v3"/><rect x="2" y="8" width="12" height="9" rx="1.5"/></svg><span>Find the west railway chest</span></button>
				<footer>${ app.isMobile ? 'Tap the header to fold the controls.' : 'Click sea to look · Esc releases cursor<br>F fly &nbsp; E doors &nbsp; L lamp &nbsp; V mic &nbsp; B panel' }</footer>
			</div>
			<div class="crew-front" hidden><span></span><progress max="1"></progress></div>`;
		document.body.append( root );
		this.message = root.querySelector( '.crew-notice' );
		this.bearing = root.querySelector( '.crew-bearing' );
		this.pointer = root.querySelector( '.crew-pointer' );
		this.front = root.querySelector( '.crew-front' );
		this.controls = Object.fromEntries( [ ...root.querySelectorAll( '[data-crew]' ) ].map( node => [ node.dataset.crew, node ] ) );
		const c = this.controls;
		c.invite.onclick = () => session.invite();
		c.tour.onclick = () => session.tour.open();
		c.trail.onclick = () => session.tour.open( true );
		c.link.onclick = () => c.link.select();
		c.copy.onclick = () => this.copy();
		c.leave.onclick = () => session.link?.close();
		c.mic.onclick = () => this.toggleMic();
		c.wave.onclick = () => session.action( 'wave', session.watch.wave === null );
		c.fold.onclick = () => this.collapse( ! this.folded );
		for ( const name of [ 'laser', 'flag', 'flare', 'chest' ] ) c[ name ].onclick = () => session.kit.use( name );
		const group = ( name, values, labels ) => {
			const row = root.querySelector( '[data-group=' + name + ']' );
			return values.map( ( value, i ) => {
				const b = document.createElement( 'button' );
				b.textContent = labels[ i ];
				b.onclick = () => name === 'place' ? session.place( value ) : session.action( name, value );
				row.append( b );
				return b;
			} );
		};
		this.weather = group( 'weather', weatherOptions, [ 'Calm', 'Breeze', 'Gale', 'Hurricane' ] );
		this.light = group( 'light', lightOptions, [ 'Noon', 'Dusk', 'Night' ] );
		group( 'place', [ 'west', 'yard', 'room' ], [ 'West landing', 'Yard', 'Inside' ] );
		root.addEventListener( 'click', e => { if ( e.target.closest( 'button' ) ) e.target.closest( 'button' ).blur(); } );
		document.addEventListener( 'pointerlockchange', () => this.collapse( !! document.pointerLockElement || !! session.tour?.walking ) );
		window.addEventListener( 'keydown', e => {
			if ( ! session.started || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.tagName === 'INPUT' ) return;
			if ( e.code === 'KeyV' ) this.toggleMic();
			if ( e.code === 'KeyB' ) {
				if ( document.pointerLockElement ) document.exitPointerLock();
				else this.collapse( ! this.folded );
			}
		} );
	}

	collapse( folded ) {
		this.folded = folded;
		this.root.classList.toggle( 'folded', folded );
		this.controls.fold.setAttribute( 'aria-expanded', String( ! folded ) );
		text( this.root.querySelector( '.crew-fold' ), folded ? '+' : '−' );
	}

	share( url ) {
		this.controls.link.value = url;
		this.refresh();
		this.copy();
	}

	async copy() {
		const { link, copy } = this.controls;
		try {
			await navigator.clipboard.writeText( link.value );
			text( copy, 'Copied' );
			setTimeout( () => text( copy, 'Copy' ), 3200 );
		} catch { link.focus(); link.select(); }
	}

	async toggleMic() {
		const s = this.session;
		if ( ! s.connected ) return;
		try { await s.voice.toggle(); }
		catch ( error ) {
			const message = error.name === 'NotAllowedError' ? 'Mic blocked. Allow microphone access in your browser.' : 'No microphone available. Check your audio device.';
			s.status( message );
			s.app.ui.ui.toast( message );
		}
		this.update();
	}

	refresh() {
		const s = this.session, c = this.controls, sharing = s.link?.host && ! s.connected;
		c.invite.hidden = !! s.link;
		c.trail.hidden = !! s.guest || !! s.tour?.walking;
		c.tour.hidden = s.tour?.stop === 'trail';
		text( c.tour, s.tour?.active ? 'Show tour' : s.guest ? ( s.tour?.offer ? 'Join tour' : 'Request tour' ) : 'Guide tour' );
		c.tour.disabled = !! s.guest && ! s.connected;
		c.link.hidden = c.copy.hidden = ! sharing;
		if ( ! sharing ) c.link.value = '';
		c.leave.hidden = ! s.link;
		text( c.leave, s.connected ? 'Leave session' : 'Cancel' );
		c.mic.disabled = ! s.connected;
		c.mic.title = s.connected ? 'Toggle microphone (V)' : 'Available once your friend joins';
		text( c.count, s.connected ? '2 keepers' : s.link ? '1 / 2 waiting' : 'Solo' );
		this.root.classList.toggle( 'paired', s.connected );
		for ( const [ buttons, options, key ] of [ [ this.weather, weatherOptions, 'weather' ], [ this.light, lightOptions, 'light' ] ] ) {
			buttons.forEach( ( b, i ) => {
				b.setAttribute( 'aria-pressed', String( s.watch[ key ] === options[ i ] ) );
				b.disabled = !! s.guest && ! s.connected;
			} );
		}
		const touring = s.tour?.stop === 'tsunami';
		c.wave.disabled = touring || ! s.surge.available || ( !! s.guest && ! s.connected );
		text( c.wave.lastElementChild, ! s.surge.available ? 'Tsunamis need desktop' : touring ? 'Use tour controls' :
			s.watch.wave === null ? 'Launch tsunami' : 'Stop tsunami' );
		c.wave.setAttribute( 'aria-pressed', String( s.watch.wave !== null ) );
	}

	update() {
		const { voice, surge, remote, app } = this.session, c = this.controls;
		const kit = this.session.kit, flag = !! kit.own.flag.visible;
		if ( c.laser.ariaPressed !== String( kit.pointing ) ) c.laser.ariaPressed = String( kit.pointing );
		if ( c.flag.ariaPressed !== String( flag ) ) c.flag.ariaPressed = String( flag );
		text( c.flag.lastElementChild, flag ? 'Recall' : 'Flag' );
		c.chest.firstElementChild.style.display = kit.unlocked ? 'none' : '';
		text( c.chest.lastElementChild, kit.claimed ? ( app.devArmory?.equipped ? 'Holster minigun' : 'Equip minigun' ) + ( app.isMobile ? '' : '  ·  F8' ) :
			kit.unlocked ? 'Chest open · Collect your minigun' : 'Find the west railway chest' );
		this.pointer.hidden = ! kit.remotePoint;
		if ( kit.remotePoint ) {
			const eye = app.camera.position, p = kit.remotePoint;
			const angle = ( app.freeCam ? app.fly : app.player ).yaw - Math.atan2( eye.x - p.x, eye.z - p.z );
			this.pointer.firstElementChild.style.transform = 'rotate(' + angle + 'rad)';
			this.pointer.style.color = this.session.guest ? '#ffa99a' : '#69f5df';
			text( this.pointer.lastElementChild, 'Friend’s laser · ' + Math.round( eye.distanceTo( p ) ) + ' m' );
		}
		const mute = ! voice.micOn;
		text( c.mic.lastElementChild, voice.pending ? 'Cancel' : mute ? 'Mic off' : 'Mic on' );
		if ( c.mic.ariaPressed !== String( ! mute ) ) c.mic.ariaPressed = String( ! mute );
		this.bearing.hidden = ! remote;
		if ( remote ) {
			const eye = app.camera.position, yaw = ( app.freeCam ? app.fly : app.player ).yaw;
			const angle = yaw - Math.atan2( eye.x - remote.x, eye.z - remote.z );
			this.bearing.firstElementChild.style.transform = 'rotate(' + angle + 'rad)';
			const state = ! remote.mic ? 'mic off' : voice.speaking ? 'speaking' : 'mic on';
			text( this.bearing.lastElementChild, 'Friend · ' + Math.round( eye.distanceTo( remote ) ) + ' m · ' + state );
		}
		this.front.hidden = ! surge.active;
		if ( surge.active ) {
			const rate = this.session.tour.tide?.rate;
			const timing = surge.tour ? ( rate === 0 ? 'Paused' : rate === .25 ? '¼×' : '1×' ) :
				Math.ceil( ( 1 - surge.progress ) * surge.duration ) + ' s left';
			text( this.front.firstElementChild, surge.status + ' · ' + timing );
			this.front.lastElementChild.value = surge.progress;
		}
	}
}
