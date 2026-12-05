const path = require('path');
const mongoose = require('mongoose');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

async function main() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required');

  process.env.BOT_SIMULATION_ENABLED = 'false';
  const { recalibrateEconomyBots } = require('../jobs/botSimulationJob');
  try {
    await mongoose.connect(process.env.MONGO_URI);
    const summary = await recalibrateEconomyBots();
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error('Bot recalibration failed:', error.message);
  process.exitCode = 1;
});
