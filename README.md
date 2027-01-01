# Two Keepers

**[Play the multiplayer sandbox](https://thehillbeyondthisone.github.io/seven-hunters-multiplayer/)** · [Play the original story](https://thehillbeyondthisone.github.io/seven-hunters/) · [Original repository](https://github.com/thehillbeyondthisone/seven-hunters)

Take the west landing together on Eilean Mòr. Walk the island, open the station, fly above the lighthouse and see how far a wall of Atlantic water can reach. This is an independent two-player fork of Seven Hunters, based on [the single-player release](https://github.com/thehillbeyondthisone/seven-hunters/commit/a5bad78d0147dfc9cfdce97e0947c2b11c8aa66f). It starts in free exploration and leaves the story save alone.

## Meet on the island

1. Both players should use a desktop browser with WebGPU. Headphones make it easier to hear where your friend is standing.
2. One player chooses **Enter the sandbox**, then **Invite a friend**. Send the copied link privately. If the browser blocks clipboard access, select and copy the link in the panel.
3. Keep that tab open. The second player opens the link and chooses **Join your friend**. The invitation works for one connection and expires after ten minutes. After a disconnect, create a new one.
4. When both keepers appear, press **V** to enable your microphone. Each player decides separately. Press **V** again or leave the session to release the microphone. You can play without granting access.

| Control | Action |
| --- | --- |
| Click the view / Esc | Capture the mouse / return to the controls |
| WASD / Shift / Space | Walk / run / jump |
| F, then E or Q | Toggle flight, then rise or descend |
| E / L | Use a nearby door or gate / toggle your lantern |
| V / M | Toggle your microphone / mute game output including incoming voice |
| B | Show or fold the island panel |
| Move to | Travel to the west landing, station yard or keepers’ room independently |

Either keeper can change the light and weather, work the doors and gates, or start and stop a tsunami. The arrow indicates your friend’s direction relative to your view. Listen for their footsteps and the sound of the breaking waves.

For a good view, select **West landing** and **Launch tsunami**. Watch the water pull back, then take flight before the main crest. Three pulses approach from slightly different directions over 70 seconds. The middle one can flood the station. The heights are fictional offshore inputs for this experiment. Local rendering, individual swells and spray can vary between machines. Mobile uses a lighter water renderer without the tsunami simulation.

## Guide a developer tour

Press **Esc** to release the mouse and choose **Guide tour** in the island panel. You can rehearse solo. When a friend is connected, they can choose **Join tour** or stay where they are and join later. The guide picks the stop with **Next**, **Back** or the location menu. Either keeper can change the demonstration for both players.

| Stop | Try this together |
| --- | --- |
| Oil store | Walk within 2.6 m of the stand. Read the model size and loading time, then hide and show the oil can to see how much work gets reused. |
| Timber rack | Compare the finished boards with the UV grid, generated grain and normals. Watch a moving light catch detail on a flat surface. |
| West tramway | Look toward the lamp. Switch between clear air, breath and fog, and compare how much of the light reaches you. |
| West landing | With headphones, compare left and right, near and far, then pin the bell and walk around it. Compare mono and spatial voice if you both want to talk. |
| Station yard | Watch the joints as the keeper walks or swims. Choose **Low detail** to compare the two versions of the coat mesh. |

Open **Guide notes** for prompts. **G** folds the notes and **Z** places or clears a meeting point at the guide’s position. Untick **Travel with tour** to walk between stops yourself. **Return to stop** brings just you back. Leaving the tour keeps the multiplayer session and your microphone settings intact.

## Connections and privacy

The game is public. Anyone with the unexpired invite can claim the second place, so share it only with your friend. The random key lives in the URL fragment. The browsers use it to encrypt the WebRTC offer and answer with Web Crypto. Two public MQTT services ([EMQX](https://www.emqx.com/en/mqtt/public-mqtt5-broker) and [HiveMQ](https://www.hivemq.com/mqtt/public-mqtt-broker/)) carry these short-lived introductions. Tabs on the same origin can also introduce themselves over BroadcastChannel.

Once connected, the signalling clients close. Movement, island changes and microphone audio travel directly between the two browsers via WebRTC. The game does not record voice. As with any direct call, your peer may learn your network address. The host orders shared changes and supplies the event clock. There is no persistent world server.

If the connection times out, check that the host is still waiting, try a new invite, and try another network if necessary. Restricted networks can block the public signalling services or require a TURN relay. This build uses STUN for direct connections and has no TURN service. Microphone access requires HTTPS or localhost.

## Development

Use Node 22.12+ and run `npm ci`, then `npm run dev`. Run `npm run build` for a static build. The GitHub Pages workflow deploys this repository’s own `main`.

- `npm run test:multiplayer` checks the shared state, timing, microphone lifecycle, water simulation and character rig. The character test uses headless WebGPU.
- `npm run test:tour` checks invitations, synchronized demos, audio routing, timber materials and the animated skeleton. The last two checks use headless WebGPU.
- `npm run test:multiplayer:browser -- --tour` adds a visit to all five stops to the browser test below.
- Serve the game and set `MULTIPLAYER_URL` to its URL. With Chrome and Playwright available, `npm run test:multiplayer:browser` runs two isolated browser contexts with simulated microphones. Add `-- --local` to exercise the same-browser path without MQTT. The default test URL is `http://127.0.0.1:5220/`.
- [Original game notes](STORY.md) · [Credits](CREDITS.md) · [License](LICENSE)
