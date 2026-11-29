const { loadPage } = require('./dom_stub.js');
{
  const env = loadPage({ search: '?mode=maxdist-emc&seed=7' });
  env.runFrames(4);
  const scene = env.context.GravityScene;
  const cargo = scene.sim;
  console.log('after maxdist boot: worldW', cargo.worldW, 'periodic', cargo.periodic, 'maxDist', cargo.maxDist, 'returnToStart', cargo.returnToStart);
  console.log('scene keys:', Object.keys(scene).join(','));
  console.log('context keys sample:', Object.keys(env.context).filter(k=>/play|mode|stop|game/i.test(k)).join(','));
  // try setPlayMode via GravityScene
  if (typeof scene.setPlayMode === 'function') { scene.setPlayMode('lab'); console.log('called scene.setPlayMode lab'); }
  else console.log('no scene.setPlayMode');
  env.runFrames(2);
  console.log('after lab: worldW', cargo.worldW, 'worldH', cargo.worldH, 'maxDist', cargo.maxDist, 'returnToStart', cargo.returnToStart, 'startPlanet', cargo.startPlanet, 'farthest', cargo.farthest);
  const orbit = env.context.OrbitScene;
  console.log('trade worldW', orbit.sim.worldW, 'planetCount', orbit.sim.planetCount, 'maxDist', orbit.sim.maxDist);
  console.log('bot probe worldW', scene.bot ? scene.bot.probe.worldW : 'no bot', 'maxDist', scene.bot ? scene.bot.probe.maxDist : '');
  console.log('view scale', orbit.view.scale, 'frame', orbit.view.frame);
  // now switch to tour
  if (typeof scene.setPlayMode === 'function') { scene.setPlayMode('tour'); console.log('called tour'); }
  env.runFrames(4);
  console.log('after tour: worldW', cargo.worldW, 'worldH', cargo.worldH, 'maxDist', cargo.maxDist, 'returnToStart', cargo.returnToStart, 'planetCount', cargo.planetCount);
  console.log('trade worldW', orbit.sim.worldW, 'planetCount', orbit.sim.planetCount);
  console.log('bot probe worldW', scene.bot.probe.worldW, 'maxDist', scene.bot.probe.maxDist);
  console.log('view scale', orbit.view.scale);
}
