# Power Manager

## Run

Open `index.html` in a modern browser to launch the single-screen power control
room. Play through two Easy levels on the 960 × 540 logical canvas, which scales
to fit the browser window. The backing resolution follows the displayed size
and is capped at 2× for high-density screens.

The animation loop in `main.js` uses `requestAnimationFrame` and passes a
delta-time value to `update()` for game state logic.
The game opens in its start state; click **Start Level** or press Enter/Space to play.
During play, click **Pause** or press P/Escape to pause. Pausing freezes hazards,
flow and generator animations, target indicators, and the imbalance and peak
timers without resetting generator outputs, demand, or level progress. Resume
to continue. Completing Level 01 advances to Level 02; retrying a level resets
the current run score and metrics.
Grid sprites are positioned as fixed-size game objects; each has a 4 px inset
rectangular `collisionBounds` hitbox for pointer selection and collision checks.

## Performance

Gameplay updates and drawing are capped at 60 frames per second. Static screens
are redrawn only after state-changing input or resize, and active frames reuse
their calculated power distribution. Route geometry, path lengths, and adjacency
are prepared once; runtime hazard collision checks only visit routes each hazard
can reach. This reduces repeated work and limits high-DPI canvas memory on
smaller screens.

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
range, 25 points once per run for exact generation at the current level's normal
generator targets, and 100 points for completing a level. The score HUD also
tracks the current and longest dual-target streak, precision bonuses, and level
clears. The best score is saved in browser storage. Advancing to Level 02
carries the run score and metrics forward; retrying resets them but preserves
the best score.

## Peak Hour

A 30-second countdown starts when each level begins. At peak hour, that level's
demand and priority-target ranges rise to their peak values, and generator
targets update to match. These live demand and target values are reflected in
the HUD.

To complete the level, keep the full grid balanced for 20 seconds during peak
hour. The hold timer only counts down while all demand is delivered, generation
matches demand and both generators are on their current targets, and both
priority targets are in range. It pauses when balance is lost and resumes when
restored; pausing the game also freezes the peak schedule and hold timer. The
existing 60-second continuous imbalance recovery window still applies.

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

Level 01 is an Easy, two-step tutorial. Step 1 is to activate both generators
and restore the blocked East Clinic feed. Step 2 is to balance generation and
demand while keeping both priority targets in range.

River Hydro starts offline at 30 MW and Wind Farm at 20 MW. Set them to **32 MW**
and **22 MW**. North District, East Clinic, South Quarter, and West Industrial
require 12 MW, 10 MW, 18 MW, and 14 MW respectively, for 54 MW total demand.
Targets A and B accept 10–12 MW and 8–10 MW. At peak, demand rises to 55 MW:
North District requires 13 MW and accepts 11–13 MW, while East Clinic remains
at 10 MW with a 9–10 MW range. Peak generator targets are 32 MW and 23 MW.
The HUD shows a separate live status and delivered-power range for each target.

## Level 02

Level 02 is also classified Easy and reuses the same grid and two predictable
moving hazards. Normal demand is 55 MW: North District 13 MW, East Clinic
10 MW, South Quarter 18 MW, and West Industrial 14 MW. Set River Hydro to
**32 MW** and Wind Farm to **23 MW**. Target A accepts 11–13 MW and Target B
accepts 9–10 MW. At peak, South Quarter demand increases to 19 MW (56 MW total);
the target ranges tighten to 12–13 MW for A and remain 9–10 MW. Peak generator
targets are 32 MW and 24 MW.

Both levels remain solvable at maximum generator output during simultaneous
hazard interference. Hazards provide a two-second warning, and the 60-second
continuous imbalance recovery window and 20-second peak balance hold are kept
the same to preserve the Easy classification.

The planned shortage at the start does not count toward failure. After either
generator is first activated, a 60-second continuous imbalance timer starts
for a supply shortage, excess generation, or generator output off target. It
resets only when both setpoints are correct, every consumer is served, and
both targets are in range. Keep that balance through the 20-second peak hold to
complete each level. The Level 01 completion screen offers **Next Level** and
**Replay Level**; the final level offers a replay.

## Logic tests

Open `tests.html` in a modern browser to run the standalone logic checks. The
suite exhaustively checks more than 30,000 generator activation/output,
demand-phase, and clinic-route combinations, verifies the two-step tutorial
and level transitions, checks desktop/mobile canvas pixel-ratio cases, and
simulates both hazards together through each level's peak demand. It also
verifies frame distribution reuse and bounded runtime collision checks.
