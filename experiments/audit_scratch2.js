const { loadPage } = require('./dom_stub.js');
function dump(label, env){
  const scene = env.context.GravityScene;
  const cargo = scene.sim;
  const orbit = env.context.OrbitScene;
  console.log(label, 'cargo', cargo.worldW+'x'+cargo.worldH, 'periodic', cargo.periodic, 'maxDist', cargo.maxDist, 'ret', cargo.returnToStart,
    'trade', orbit.sim.worldW+'x'+orbit.sim.worldH, 'tmax', orbit.sim.maxDist,
    'botProbe', scene.bot.probe.worldW+'x'+scene.bot.probe.worldH, 'bmax', scene.bot.probe.maxDist,
    'viewScale', orbit.view.scale.toFixed(4), 'frame', orbit.view.frame);
  console.log('  game.rule', scene.game.rule, 'startPlanet', scene.game.startPlanet, 'modeShip?', !!scene.game.modeShip, 'farthest', scene.game.farthest);
  console.log('  cargo.ship?', !!cargo.ship, 'pads?', cargo.pads===null?'null':'net', 'landedBody', cargo.landedBody);
}
{
  const env = loadPage({ search: '?mode=maxdist-emc&seed=7&fft=0' });
  env.runFrames(4);
  dump('maxdist open boot', env);
  const scene = env.context.GravityScene;
  scene.setPlayMode('tour');
  env.runFrames(4);
  dump('-> tour (open)', env);
  scene.setPlayMode('maxdist-imp');
  env.runFrames(4);
  dump('-> maxdist-imp', env);
  scene.setPlayMode('lab');
  env.runFrames(2);
  dump('-> lab', env);
  // check helperProbe via context? try to find
  console.log('helperProbe?', typeof env.context.helperProbe !== 'undefined' ? env.context.helperProbe.worldW : 'not exposed');
  // check fieldRenderer backend
  console.log('fieldRenderer backend', scene.fieldRenderer ? scene.fieldRenderer.backend() : 'none');
  // check AREA_BOX via orbit view? view scale for full frame?
  const orbit = env.context.OrbitScene;
  console.log('orbit view', JSON.stringify(orbit.view));
}
{
  const env = loadPage({ search: '?mode=maxdist-emc&seed=7' });
  env.runFrames(4);
  dump('maxdist periodic boot', env);
  const scene = env.context.GravityScene;
  // toggle periodic off via setPeriodic
  scene.setPeriodic(false);
  env.runFrames(4);
  dump('-> periodic off (still maxdist?)', env);
  console.log('game.rule', scene.game.rule);
}
