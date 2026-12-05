const BASE_ASSETS = require('../config/marketAssets');

const assetsBySymbol = new Map();
for (const asset of BASE_ASSETS) {
  const existing = assetsBySymbol.get(asset.symbol);
  if (existing && (existing.category !== asset.category || asset.category === 'rps-member')) {
    throw new Error(`Conflicting market asset identity: ${asset.symbol}`);
  }
  if (!existing) assetsBySymbol.set(asset.symbol, asset);
}

const catalog = [...assetsBySymbol.values()];

function getMarketUniverse() {
  return catalog;
}

module.exports = { getMarketUniverse };
