import { Vector3 } from '../../engine/index.js';
import { route, stops } from './Stops.js';
import { TrailBeacons } from './TrailBeacons.js';

const setText = ( node, value ) => { if ( node.textContent !== value ) node.textContent = value; };
const title = site => stops[ site.key ].title;
const inYard = p => p.x > -27 && p.x < 13 && p.z > -6 && p.z < 21;
const gate = { x: -12, z: 21 };
const radius = 4.5;

// Spatial order is independent of the guided route. Use the gate to get
// through the wall, even when the nearest lantern is on the other side.
export function trailTarget( position, sites, visited ) {
	let nearest, next;
	for ( const site of sites ) {
		site.distance = Math.hypot( site.x - position.x, site.y + 1.45 - position.y, site.z - position.z );
		if ( ! nearest || site.distance < nearest.distance ) nearest = site;
		if ( ! visited.has( site.key ) && ( ! next || site.distance < next.distance ) ) next = site;
	}
	const destination = next || nearest;
	const viaGate = inYard( position ) !== inYard( destination ) && position.y < 86 &&
		Math.hypot( position.x - gate.x, position.z - gate.z ) < 43;
	return { destination, waypoint: viaGate ? gate : destination,
		near: nearest.distance <= radius && inYard( position ) === inYard( nearest ) ? nearest : null };
}

export class Trail {
	constructor( tour, ink ) {
		this.tour = tour;
		const { session } = tour;
		this.sites = route.map( ( key, index ) => {
			const [ x, z, yaw ] = stops[ key ].beacon;
			return { key, index, x, y: session.app.terrainData.heightAt( x, z ), z, yaw };
		} );
		this.beacons = new TrailBeacons( session, this.sites );
		this.point = new Vector3();
		const wrap = this.wrap = document.createElement( 'div' );
		wrap.className = 'tour-trail';
		wrap.innerHTML = `
			<aside class="trail-compass" aria-label="Walking trail">
				<svg viewBox="0 0 50 50" aria-hidden="true">
					<circle cx="25" cy="25" r="21" fill="none" stroke="#e5bc7b" stroke-opacity=".6"/>
					<circle cx="25" cy="25" r="18" fill="none" stroke="#ffe4ae" stroke-dasharray="1 3.71"/>
					<path d="M25 0v8m0 34v8M0 25h8m34 0h8" stroke="#efc687"/>
					<g><path d="M25 8 31 25 25 22 19 25Z" fill="#a5ffe2"/><path d="M25 41 19 25 25 28 31 25Z" fill="#bd8e54"/></g>
				</svg>
				<div><small></small><strong></strong><div class="trail-count"></div></div>
				<button data-trail="leave" aria-label="Leave trail" title="Leave trail">×</button>
			</aside>
			<div class="trail-sign" hidden><span><svg viewBox="0 0 32 32"><path/></svg><b></b></span></div>
			<button class="trail-open" data-trail="open" hidden><kbd>T</kbd><span><small></small><strong></strong></span><i>→</i></button>`;
		document.body.append( wrap );
		this.compass = wrap.querySelector( 'aside' );
		this.needle = wrap.querySelector( 'g' );
		this.counter = wrap.querySelector( 'small' );
		this.destination = wrap.querySelector( 'strong' );
		this.sign = wrap.querySelector( '.trail-sign' );
		this.ink = ink;
		this.prompt = wrap.querySelector( '.trail-open' );
		this.prompt.onclick = () => this.open();
		wrap.querySelector( '[data-trail=leave]' ).onclick = () => tour.exit();
		this.dots = this.sites.map( () => {
			const dot = document.createElement( 'i' );
			wrap.querySelector( '.trail-count' ).append( dot );
			return dot;
		} );
	}

	refresh() {
		const { tour } = this;
		this.compass.hidden = tour.stop !== 'trail';
		this.sign.hidden = this.prompt.hidden = true;
		this.near = null;
		this.counter.textContent = 'Island trail  /  ' + tour.visited.size + ' of ' + route.length;
		this.sites.forEach( ( site, i ) => this.dots[ i ].classList.toggle( 'found', tour.visited.has( site.key ) ) );
	}

	open() {
		if ( ! this.near ) return;
		if ( document.pointerLockElement ) document.exitPointerLock();
		this.tour.discover( this.near.key );
	}

	update( dt ) {
		const { tour } = this, { app } = tour.session;
		const { camera } = app, pos = camera.position;
		this.beacons.update( dt, tour.stop, tour.visited );
		const { near, destination: dest, waypoint: w } = trailTarget( pos, this.sites, tour.visited );
		if ( ! this.compass.hidden ) {
			const yaw = ( app.freeCam ? app.fly : app.player ).yaw;
			const turn = yaw - Math.atan2( pos.x - w.x, pos.z - w.z );
			this.needle.setAttribute( 'transform', 'rotate(' + turn * 180 / Math.PI + ' 25 25)' );
			const place = w === gate ? 'South gate' : stops[ dest.key ].place;
			const distance = Math.hypot( pos.x - w.x, pos.z - w.z );
			setText( this.destination, tour.visited.size === route.length ? 'All six discovered' :
				w === gate && distance < 3 ? 'E · Use the gate' : place + ' · ' + Math.round( distance ) + ' m' );
		}
		const available = near && near.key !== tour.stop ? near : null;
		if ( this.near !== available ) {
			this.near = available;
			this.prompt.hidden = ! available;
			if ( available ) {
				this.prompt.querySelector( 'strong' ).textContent = title( available );
				this.prompt.querySelector( 'small' ).textContent = tour.visited.has( available.key ) ? 'Revisit demo' : 'Explore demo';
			}
		}
		// A single short tether above the closest visible beacon. The compass
		// takes over beyond walking distance or when the light is behind you.
		const site = near || dest;
		if ( this.compass.hidden || site.distance > 42 || site.distance < 1.4 || w === gate && ! near ) {
			this.sign.hidden = true;
			return;
		}
		camera.updateMatrixWorld();
		const p = this.point.set( site.x, site.y + 2.12, site.z ).project( camera );
		const x = ( 1 + p.x ) * innerWidth / 2, y = ( 1 - p.y ) * innerHeight / 2;
		this.sign.hidden = p.z < -1 || p.z > 1 || x < 90 || x > innerWidth - 90 || y < 118 || y > innerHeight - 60;
		if ( this.sign.hidden ) return;
		if ( site !== this.displayed ) {
			this.sign.querySelector( 'path' ).setAttribute( 'd', this.ink[ site.key ] );
			this.sign.querySelector( 'b' ).textContent = title( site );
			this.displayed = site;
		}
		this.sign.style.transform = 'translate(' + x + 'px,' + y + 'px)';
	}

	dispose() {
		this.beacons.dispose();
		this.wrap.remove();
	}
}
