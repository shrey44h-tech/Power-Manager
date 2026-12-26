# Power Manager

## Run

Open `index.html` in a modern browser to launch the single-screen power control
room. Its grid map, generators, distribution lines, and consumer zones are laid
out on a 960 × 540 logical canvas that scales to fit the browser window and
adjusts its rendering resolution for high-density displays.

The animation loop in `main.js` uses `requestAnimationFrame` and passes a
delta-time value to `update()` for game state logic.
The game opens in its start state; click **Start Level** or press Enter/Space to play.
During play, click **Pause** or press P/Escape to pause. Pausing freezes hazards,
flow and generator animations, target indicators, and the imbalance and peak
timers without resetting generator outputs, demand, or level progress. Resume
to continue; completed and failed states offer a level restart.
Grid sprites are positioned as fixed-size game objects; each has a 4 px inset
rectangular `collisionBounds` hitbox for pointer selection and collision checks.

Click a generator on the map to open its controls. Use the button to activate or
deactivate it, drag the output slider, or use the **-1**/**+1** controls to
change its output in 1 MW steps.
Active generators show a rotating energy ring, and activation pulses the
generator. Live routes carry moving electricity particles; target indicators
pulse with their status, hazard warnings pulse before interference, and
interfered routes crackle with sparks. A brief expanding green pulse celebrates
successful peak balancing. Generator activation and shutdown have distinct
two-note sounds; route changes and the start of power flow have distribution
chimes. Shortage and overload warnings pulse in the HUD and sound once when
each warning state begins. Separate musical cues play on level completion and
failure. Sound begins on the first supported user action.
The status bar tracks total generated power and net generation-demand balance.
Generator cards show RUN, IDLE, or OFF at a glance; the selected generator's
controls panel displays its full operating status.
Consumer zones are shown as building sprites with individual MW requirements.
Total electricity demand is summed from those requirements and remains visible
in the HUD while generator controls are open. Priority targets A and B must
both stay within their own acceptable delivered-power ranges at the same time.
North District (A) accepts 10–12 MW; East Clinic (B) accepts 8–10 MW.

The primary objective is to match each generator's target output and total
generation to total demand (0 MW net balance). The HUD reports **Balanced**
when all setpoints match, **Overloaded** when generation exceeds demand,
**Underpowered** when demand is not met, and **Setpoint Mismatch** when net
generation is balanced but an individual generator is off target.

## Scoring

Earn 10 points for each continuous second that both priority targets stay in
range, 25 points once per run for exact 54 MW generation with River Hydro at
32 MW and Wind Farm at its normal 22 MW target, and 100 points for completing
the fully balanced level. The score HUD also tracks the current and longest
dual-target streak, precision bonuses, and level clears. The best score is
saved in browser storage; restarting a level resets the run score but
preserves the best.

## Peak Hour

A 30-second countdown starts when play begins. At peak hour, total demand rises
to 55 MW: North District requires 13 MW and accepts 11–13 MW, while East
Clinic's 10 MW demand remains the same but its acceptable range tightens to
9–10 MW. Generator targets update to River Hydro 32 MW and Wind Farm 23 MW.
These live demand and target values are reflected in the HUD.

To complete the level, keep the full grid balanced for 20 seconds during peak
hour. The hold timer only counts down while all demand is delivered, generation
matches demand and both generators are on their current targets, and both
priority targets are in range. It pauses when balance is lost and resumes when
restored; pausing the game also freezes the peak schedule and hold timer. The
existing 60-second continuous imbalance failure rule still applies.

Generator feeds connect to the city hub, then branch to each consumer. Click a
grid route to block or restore it; blocked routes are dashed red and cannot
carry power. Live routes with power show moving flow highlights. Delivery
totals and per-consumer served/unserved demand update from the remaining
unblocked paths.

Startup geometry checks reject off-screen or overlapping sprites, moving hazard
paths that cross sprites, malformed connections, and routes through
non-endpoint sprites or obstacles. Hazard crossings are checked against their
declared routes. During play, blocked and interfered connection states are
calculated once per distribution update and reused by pathfinding and rendering.
Two predictable electrical interference hazards are active: a vertical sweep
across the main trunk at 30 px/s and an orbiting pulse across the south feeder
at 1.1 rad/s. Amber dashed routes and a header countdown warn two seconds before
impact. During interference, affected routes turn red and dashed and lose 8%
transfer efficiency rather than closing completely. The generator controls
remain available: temporarily raise output to cover the transfer loss, then
return generators to their current phase targets once the hazard clears.

## Level 01

Level 01 starts with River Hydro offline at 30 MW and Wind Farm offline at
20 MW. Set River Hydro to **32 MW** and Wind Farm to **22 MW**. The North
District, East Clinic, South Quarter, and West Industrial
require 12 MW, 10 MW, 18 MW, and 14 MW respectively, for a total demand of
54 MW. Activate both generators and restore the blocked East Clinic feed.
North District (Target A) and East Clinic (Target B) must both remain in their
acceptable ranges (10–12 MW and 8–10 MW) simultaneously, along with the
remaining loads, to balance the grid.
The HUD shows a separate live status and delivered-power range for each target.
Three fixed obstacles mark blocked areas without overlapping interactive
objects or power routes.

The planned shortage at the start does not count toward failure. After either
generator is first activated, a 60-second continuous imbalance timer starts
for a supply shortage, excess generation, or generator output off target. It
resets only when both setpoints are correct, every consumer is served, and
both targets are in range. Meeting all these conditions completes the level.
Completion and failure each display a **Retry Level** button, which restores
both generator setpoints and the blocked East Clinic feed.
