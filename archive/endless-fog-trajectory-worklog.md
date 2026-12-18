# Endless fog trajectory worklog

The free-fly fog forecast uses a separate `fogViewSim`. It received the active
world dimensions and sources but not endless topology or its seed, so its
finite-map edge check cut the player's trace almost immediately after leaving
the bounded window. It now follows the run's topology and seed. The no-known-
sources case is covered as well: the fog horizon still draws a few seconds.

A `leaves map` warning is no longer raised from a masked forecast while an
active hidden well could bend the path; the warning remains for a clear or
fully known trajectory.

Validation: `freefly_fog_test` (27 checks), `explorer_fog_test`,
`endless_slide_test` (17 checks), `endless_convergence_test` (18 checks),
`multiplayer_impulse_test`, and `git diff --check` passed.

Next step: visually confirm the partial red fog trajectory and burn label in
an endless free-fly run with bot control off.
