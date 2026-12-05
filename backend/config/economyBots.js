module.exports = [
  { username: 'ByteJackal', archetype: 'Momentum trader', risk: 0.74, activity: 0.86, spending: 0.34, marketBias: ['rps-member', 'option'], gameBias: ['rps', 'blackjack', 'minefield'] },
  { username: 'ClipForge', archetype: 'Casino grinder', risk: 0.68, activity: 0.8, spending: 0.48, marketBias: ['stock', 'rps-member'], gameBias: ['blackjack', 'slots', 'coinflip'] },
  { username: 'DriftPacket', archetype: 'Dividend stacker', risk: 0.34, activity: 0.62, spending: 0.28, marketBias: ['rps-member', 'stock'], gameBias: ['puzzle', 'rps'] },
  { username: 'NullOrbit', archetype: 'Balanced player', risk: 0.5, activity: 0.7, spending: 0.44, marketBias: ['stock', 'crypto', 'rps-member'], gameBias: ['rps', 'minefield', 'blackjack'] },
  { username: 'RazorMint', archetype: 'High-volatility hunter', risk: 0.9, activity: 0.76, spending: 0.38, marketBias: ['crypto', 'option'], gameBias: ['slots', 'minefield', 'blackjack'] },
  { username: 'PaperVex', archetype: 'Careful collector', risk: 0.42, activity: 0.58, spending: 0.72, marketBias: ['stock', 'rps-member'], gameBias: ['puzzle', 'rps'] },
  { username: 'StoneTempo', archetype: 'Steady accumulator', risk: 0.3, activity: 0.55, spending: 0.25, marketBias: ['stock', 'rps-member'], gameBias: ['puzzle', 'rps'] },
  { username: 'GlassRook', archetype: 'Swing trader', risk: 0.82, activity: 0.78, spending: 0.52, marketBias: ['option', 'crypto', 'rps-member'], gameBias: ['blackjack', 'slots', 'minefield'] },
  { username: 'EchoLynx', archetype: 'Achievement chaser', risk: 0.56, activity: 0.9, spending: 0.58, marketBias: ['rps-member', 'stock'], gameBias: ['rps', 'puzzle'] },
  { username: 'SignalMoth', archetype: 'Low-noise investor', risk: 0.24, activity: 0.48, spending: 0.22, marketBias: ['stock'], gameBias: ['puzzle', 'rps'] },
  { username: 'TurboCrane', archetype: 'Fast earner', risk: 0.62, activity: 0.95, spending: 0.66, marketBias: ['crypto', 'rps-member'], gameBias: ['rps', 'blackjack', 'coinflip'] },
  { username: 'VantaDice', archetype: 'Wildcard', risk: 0.98, activity: 0.72, spending: 0.5, marketBias: ['option', 'crypto'], gameBias: ['slots', 'blackjack', 'minefield'] },
  { username: 'NeonLatch', archetype: 'Shop tactician', risk: 0.46, activity: 0.68, spending: 0.84, marketBias: ['rps-member', 'stock'], gameBias: ['minefield', 'puzzle', 'rps'] },
  { username: 'QuartzPilot', archetype: 'Macro player', risk: 0.6, activity: 0.64, spending: 0.36, marketBias: ['stock', 'crypto'], gameBias: ['blackjack', 'puzzle', 'rps'] },
  { username: 'StaticWarden', archetype: 'Defensive player', risk: 0.18, activity: 0.52, spending: 0.3, marketBias: ['stock', 'rps-member'], gameBias: ['puzzle', 'minefield'] }
].map((bot) => ({
  ...bot,
  startingBalance: Math.round(350 + bot.activity * 450 + bot.risk * 200),
}));
