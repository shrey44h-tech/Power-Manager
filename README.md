# Power Manager

## Run

Open `index.html` in a modern browser to launch the single-screen power control
room. Its grid map, generators, distribution lines, and consumer zones are laid
out on a 960 × 540 logical canvas that scales to fit the browser window and
adjusts its rendering resolution for high-density displays.

The animation loop in `main.js` uses `requestAnimationFrame` and passes a
delta-time value to `update()` for game state logic.
Grid sprites are positioned as fixed-size game objects; each has a 4 px inset
rectangular `collisionBounds` hitbox for pointer selection and collision checks.

Click a generator on the map to open its controls. Use the button to activate or
deactivate it, and drag the output slider to change its generation level.
Activation pulses the generator, and live routes show moving electricity-flow
highlights. Short Web Audio tones confirm generator and route controls, output
changes, and level outcomes; sound begins on the first supported user action.
The status bar tracks total generated power and net generation-demand balance.
Generator cards show RUN, IDLE, or OFF at a glance; the selected generator's
controls panel displays its full operating status.
Consumer zones are shown as building sprites with individual MW requirements.
Total electricity demand is summed from those requirements and remains visible
in the HUD while generator controls are open.

The primary objective is to match total generation to total demand (0 MW net
balance). The HUD reports **Balanced** at zero, **Overloaded** when generation
exceeds demand, and **Underpowered** when generation falls short.

Generator feeds connect to the city hub, then branch to each consumer. Click a
generator-to-consumer grid route to block or restore it; blocked routes are
dashed red and cannot carry power. Delivery totals and per-consumer
served/unserved demand update from the remaining unblocked paths.

Fixed obstacle sprites use collision bounds that are checked against every
interactive grid object and power-line segment. A route intersecting an obstacle
is treated as blocked and cannot deliver electricity.

## Level 01

Level 01 starts with River Hydro offline and set to 30 MW. The North District,
East Clinic, and South Quarter require 12 MW, 10 MW, and 18 MW respectively.
Select and activate the generator, restore the blocked south route, then adjust
output to 40 MW to serve all three consumers and balance the grid. Three fixed
obstacles mark blocked areas without overlapping interactive objects or power
routes.

The planned shortage at the start does not count toward failure. After the
generator is first activated, unmet demand starts a 60-second continuous
shortage timer; serving every consumer resets it. Matching generation exactly
to demand with every consumer served completes the level. Completion and
failure each display a **Retry Level** button, which restores the initial
generator output and blocked south route.
