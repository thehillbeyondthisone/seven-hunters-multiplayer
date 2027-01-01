import { validPlayback } from '../SurgeTime.js';
// Keep the small controllers in the multiplayer bundle. After a Pages
// release, an open tab can no longer fetch a previous build's split chunks.
// Models, textures, audio nodes and exhibits are still created on demand.
import { CargoDemo } from './CargoDemo.js';
import { MaterialDemo } from './MaterialDemo.js';
import { AirDemo } from './AirDemo.js';
import { SoundDemo } from './SoundDemo.js';
import { AvatarDemo } from './AvatarDemo.js';
import { TsunamiDemo } from './TsunamiDemo.js';

// Only named stops, modes, clock settings and bounded coordinates cross WebRTC.
// Each browser opens its own local copy of the models, text and sound graph.
export const stops = {
	cargo: {
		title: 'Lazy loading', place: 'Oil store', start: 'near',
		view: [ 9.25, 5.15, 9.25, 81.99, 1.55, .65 ],
		beacon: [ 7.1, 3.3, .65 ],
		load: () => CargoDemo,
		intro: 'The island starts without this enlarged oil can. Watch the stand as your browser requests a separate 3D file.',
		modes: {
			near: [ 'Approach', 'Walk within 2.6 m of the stand or choose Load now. Either keeper can trigger the first request.' ],
			load: [ 'Load now', 'Each browser fetches its own GLB file. It contains the triangles and three image maps. Hide it, then show it again to skip that work.' ],
			hide: [ 'Hide', 'Drawing stops. If you loaded the can, its mesh and maps stay in memory. Choose Show to reuse them without another request.' ],
			spin: [ 'Turn', 'Look for changes in the reflections. The shader reads color, surface direction and a packed map of material properties.' ],
		},
		note: 'Ask what should load before the first frame. The keeper model starts loading with the island. We defer this enlarged oil can until someone approaches. That saves startup work at the cost of a short wait on first use.',
	},
	wood: {
		title: 'Grain and light', place: 'Timber rack', start: 'uv',
		view: [ 6, 16.95, 6, 81.95, 14, .46 ],
		beacon: [ 3.55, 15.15, .7 ],
		load: () => MaterialDemo,
		intro: 'The left boards use the station finish. On the right you can take that same material apart, one layer at a time.',
		modes: {
			uv: [ 'UV grid', 'U and V are two coordinates on the surface. Follow the red U axis as it turns with the upright board. Each square spans 10 cm.' ],
			grain: [ 'Grain', 'Seeded noise makes repeatable grain on the GPU. We ship a recipe, then spend graphics memory on the generated maps.' ],
			normals: [ 'Normals', 'The shader samples neighboring heights to find the slope. The red and green channels store tilt. Here we exaggerate it so you can see it.' ],
			lit: [ 'Raking light', 'Watch the highlight catch the grain as the light sweeps across. The normals change the reflection while the silhouette stays flat.' ],
		},
		note: 'Ask what changes at the board’s edge. A normal map changes the direction used for lighting. The mesh stays put. Reusing these two maps across the station saves downloads. The raw memory reading is independent of file compression.',
	},
	air: {
		title: 'Cold air and fog', place: 'West tramway', start: 'clear',
		view: [ -80, 27, 0, 93, 0, 1.15 ],
		beacon: [ -80, 29.1, -1.65 ],
		load: () => AirDemo,
		intro: 'Keep the lighthouse in sight. Compare mist a few centimetres from your face with fog along the whole path to the lantern.',
		modes: {
			clear: [ 'Clear', 'Use the rails and the top of the tower as reference points. Now bring the visibility down to 65 m with Fog.' ],
			cold: [ 'Breath', 'Turn as you exhale. Little clouds of droplets leave each mouth, drift downwind and fade. The breath is a visual cue for cold.' ],
			fog: [ 'Fog', 'The renderer uses depth to estimate how much air lies in front of each pixel. More distant objects lose contrast first.' ],
			both: [ 'Both', 'The breath moves with the wind. The distant fog mixes each view with the color of the horizon. Try turning to face your friend.' ],
		},
		note: 'Why do the rails stay sharp as the tower fades? The haze model has a dense layer near the sea and a thinner layer higher up. The readout estimates transmission through air alone. Walls and terrain can still hide the lamp.',
	},
	sound: {
		title: 'Listening in 3D', place: 'West landing', start: 'off',
		view: [ -305, 87, -660, 0, 189, 1.45 ],
		beacon: [ -307.65, 86.65, 1.42 ],
		load: () => SoundDemo,
		intro: 'Use headphones. Try the same bell in different positions, then compare your friend’s live voice. Each keeper hears their own perspective.',
		modes: {
			off: [ 'Bell off', 'Listen to the surf and footsteps first. A bell test plays on both devices. Voice only transmits when the speaker enables their own mic with V.' ],
			left: [ 'Left', 'The bell stays three metres to your left. Compare the same sound on the right.' ],
			right: [ 'Right', 'A head-related transfer function (HRTF) gives each ear slightly different timing and tone. Now try Orbit.' ],
			near: [ 'Near', 'The source is two metres ahead. Listen to the level, then switch to Far without changing the volume.' ],
			far: [ 'Far', 'The same strike is now 36 metres away. A distance curve reduces its level with no change to the original sound.' ],
			orbit: [ 'Orbit', 'Close your eyes and point to the bell. It travels once around your head in ten seconds.' ],
			fixed: [ 'Pin bell', 'Turn and walk away. This bell stays where you placed it, five metres ahead of your starting view.' ],
			center: [ 'Mono bell', 'Both ears get the same signal. Compare this with Orbit to hear what the spatial filter adds.' ],
			voice: [ '3D voice', 'Talk while circling one another. The incoming voice follows the other keeper’s mouth and softens as they turn away.' ],
			'voice-center': [ 'Mono voice', 'The incoming voice now plays in the center without distance falloff. Switch back to 3D voice and walk apart.' ],
		},
		note: 'Have your friend turn away and locate you by ear. Direction comes from the listener’s orientation, distance from the separation between you, and voice projection from the direction the talker faces. No microphone is needed for the bell tests.',
	},
	avatar: {
		title: 'Inside a keeper', place: 'Station yard', start: 'skin',
		view: [ -10.5, 16.48, -10.5, 81.53, 14, .65 ],
		beacon: [ -8.25, 15.5, -.35 ],
		load: () => AvatarDemo,
		intro: 'This demonstration keeper uses the same model as your friend. The skeleton underneath moves the coat, boots and face.',
		modes: {
			skin: [ 'Skin', 'The boatman and the second keeper share mesh data. Each keeper has a separate pose. Look closely at the cuffs and knees.' ],
			bones: [ 'Bones', 'These lines join the actual joint positions. Each vertex can blend the motion of up to four joints, so the coat bends with an elbow.' ],
			walk: [ 'Walk', 'Watch the knee angle change. The game estimates speed from successive positions and animates the stride locally.' ],
			swim: [ 'Swim', 'The same rig leans forward and changes its arm and leg motion. Here it stays on the spot so you can inspect the joints.' ],
			far: [ 'Low detail', 'This forces the distant mesh up close. Compare the silhouette and vertex count with Skin. Both meshes use the same bones.' ],
		},
		note: 'Ask whether the network sends all those bones. The browsers exchange position, gaze, movement mode and mic state. Each machine interpolates poses, animates the keeper and uses received speech energy to move the jaw.',
	},
	tsunami: {
		title: 'A shared tsunami', place: 'West overlook', start: 'reset',
		view: [ -665, 525, -345, 23, 103, 1.5, 205 ],
		closeView: [ -240, 300, -394, 64, 112, 1.5, 185 ],
		beacon: [ -240, 60, -1.1 ],
		load: () => TsunamiDemo,
		intro: 'West Landing in profile',
		modes: {
			play: [ 'Play 1×', 'Watch the low point move toward shore. Each cell stores depth and momentum. Each tick transfers water between neighbours.' ],
			slow: [ 'Slow ¼×', 'The same 30 ticks now take four seconds. Follow the crest over the rising seabed. You can still fly and talk at normal speed.' ],
			pause: [ 'Pause', 'Compare your tick with the last one your friend reported. The guide sends a time, speed and tick. Each browser computes the water locally.' ],
			step: [ '+1 tick', 'One click advances both simulations by 1/30 of a second. Each browser recalculates the flow locally. Compare your tick numbers again.' ],
			crest: [ 'Main crest', 'At tick 540 we add a 160 m pulse offshore. The first flood is still moving. Choose Slow to watch the two flows meet.' ],
			reset: [ 'Reset', 'Choose Play or jump to Main crest. The sea is a grid of 160 × 160 cells, each 9.6 m wide. Gold traces the seabed.' ],
		},
		note: 'Pause and ask your friend to advance one tick. Pings help the guest estimate the guide’s clock. Each browser runs the same shallow-water equations on the same terrain. If one falls behind, it replays up to six ticks per frame. The tick readings let you check the result. Local ripples and spray can still differ. The three offshore pulses are fictional.',
	},
};

export const route = Object.keys( stops );
export const validMode = ( stop, mode ) => typeof stop === 'string' && Object.hasOwn( stops, stop ) &&
	typeof mode === 'string' && Object.hasOwn( stops[ stop ].modes, mode );

export function validOffer( msg ) {
	return Number.isSafeInteger( msg.id ) && msg.id > 0 &&
		( msg.stop === 'trail' ? msg.walking === true && msg.mode === 'explore' : validMode( msg.stop, msg.mode ) ) &&
		( msg.grid === undefined || typeof msg.grid === 'boolean' ) &&
		( msg.walking === undefined || typeof msg.walking === 'boolean' ) &&
		( msg.visited === undefined || ( Array.isArray( msg.visited ) && msg.visited.length <= route.length && msg.visited.every( s => route.includes( s ) ) ) ) &&
		( msg.stop !== 'tsunami' || validPlayback( msg.tide, msg.mode ) ) &&
		( msg.mark === null || ( Array.isArray( msg.mark ) && msg.mark.length === 3 && msg.mark.every( x => Number.isFinite( x ) && Math.abs( x ) < 1e5 ) ) );
}
