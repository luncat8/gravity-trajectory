const { loadPage } = require('./dom_stub.js');
function dump(label, env){
  const scene = env.context.GravityScene;
  const cargo = scene.sim;
  const orbit = env.context.OrbitScene;
  console.log(label, 'cargo', cargo.worldW+'x'+cargo.worldH, 'periodic', cargo.periodic, 'maxDist', cargo.maxDist, 'ret', cargo.returnToStart,
    'trade', orbit.sim.worldW+'x'+orbit.sim.worldH,
    'viewScale', orbit.view.scale.toFixed(4), 'frame', orbit.view.frame);
  console.log('  game.rule', scene.game.rule, 'startPlanet', scene.game.startPlanet, 'modeShip?', !!scene.game.modeShip);
}
{
  const env = loadPage({ search: '?mode=maxdist-emc&seed=7' });
  env.runFrames(4);
  dump('maxdist periodic boot', env);
  const scene = env.context.GravityScene;
  scene.setPeriodic(false);
  env.runFrames(4);
  dump('-> periodic off', env);
  console.log('game.rule', scene.game.rule, 'game.on', scene.game.on);
  // check cargo ship after tour: cargo.ship false but game.modeShip true stale
  scene.setPlayMode('tour');
  env.runFrames(4);
  dump('-> tour', env);
  console.log('cargo.ship', scene.sim.ship, 'game.modeShip', scene.game.modeShip ? 'stale' : 'null');
  // launch in tour and check dnf? tour sim maxDist true means finish will set dnf if returnToStart true and not landing on startPlanet (which is -1? startPlanet cleared by clearCargo? Actually cargo.startPlanet after launch = origin, so dnf = maxDist && returnToStart && (reason!==impact || body!==origin). For tour, returnToStart true stale, so any tour flight not landing on origin will be dnf=true. But tour doesn't read dnf, so harmless? Still wrong.
  // Check helperProbe via GravityScene? search context
  console.log('context helperProbe?', 'helperProbe' in env.context);
  // Try to get helperProbe from bot? No.
  // Check slotModeShip via context?
  console.log('slotModeShip?', 'slotModeShip' in env.context ? env.context.slotModeShip.map(s=>!!s) : 'not exposed');
  console.log('maxDistMode?', 'maxDistMode' in env.context ? env.context.maxDistMode : 'not exposed (let)');
}
