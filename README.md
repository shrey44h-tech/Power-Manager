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
in the HUD while generator controls are open. Priority targets A and B must
both stay within their own acceptable delivered-power ranges at the same time.
North District (A) accepts 10–12 MW; East Clinic (B) accepts 8–10 MW.

The primary objective is to match total generation to total demand (0 MW net
balance). The HUD reports **Balanced** at zero, **Overloaded** when generation
exceeds demand, and **Underpowered** when generation falls short.

Generator feeds connect to the city hub, then branch to each consumer. Click a
grid route to block or restore it; blocked routes are dashed red and cannot
carry power. Live routes with power show moving flow highlights. Delivery
totals and per-consumer served/unserved demand update from the remaining
unblocked paths.

Fixed obstacle sprites use collision bounds that are checked against every
interactive grid object and power-line segment. A route intersecting an obstacle
is treated as blocked and cannot deliver electricity.
Two electrical interference hazards are active: a vertical sweep across the
main trunk and an orbiting pulse across the south feeder. Their collision bounds
move with them and temporarily block any power connection they intersect;
affected lines turn red and dashed until the hazard passes.
When interference temporarily interrupts distribution, wait for the affected
hazard to move clear before balancing the grid.

## Level 01

Level 01 starts with River Hydro offline at 30 MW and Wind Farm offline at
20 MW. The North District, East Clinic, South Quarter, and West Industrial
require 12 MW, 10 MW, 18 MW, and 14 MW respectively, for a total demand of
54 MW. Activate both generators, restore the blocked East Clinic feed, then
adjust their combined output to 54 MW. North District (Target A) and East
Clinic (Target B) must both remain in their acceptable ranges (10–12 MW and
8–10 MW) simultaneously, along with the remaining loads, to balance the grid.
The HUD shows a separate live status and delivered-power range for each target.
Three fixed obstacles mark blocked areas without overlapping interactive
objects or power routes.

The planned shortage at the start does not count toward failure. After either
generator is first activated, unmet demand starts a 60-second continuous
shortage timer; serving every consumer resets it. Matching generation exactly
to demand with every consumer served and both targets in range completes the
level. Completion and failure each display a **Retry Level** button, which
restores both generator setpoints and the blocked East Clinic feed.
