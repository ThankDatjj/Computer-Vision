const assert = require('node:assert/strict');
const test = require('node:test');

const { assessDeclaredPrice, calculateMarketBasedPrice } = require('../services/priceService');
const { assertShopeeSearchAvailable, isNavigationContextError, isSimilarProduct } = require('../services/shopeeService');

test('calculates the condition-adjusted price from the arithmetic mean', () => {
  const price = calculateMarketBasedPrice([
    { price: 10000 },
    { price: 20000 },
    { price: 21000 }
  ], { overall_condition_percent: 100 });

  assert.equal(price, 17000);
});

test('filters invalid listing prices before calculating the mean', () => {
  const price = calculateMarketBasedPrice([
    { price: 10000 },
    { price: 'invalid' },
    { price: 20000 }
  ], { overall_condition_percent: 100 });

  assert.equal(price, 15000);
});

test('keeps the user purchase price available as an offline pricing anchor', () => {
  const integrity = assessDeclaredPrice(12000000, { max: 5000000 }, []);

  assert.equal(integrity.declaredPrice, 12000000);
  assert.equal(integrity.marketDataAvailable, false);
  assert.equal(integrity.isSuspicious, false);
});

test('only flags an unusually high declared price when market data is available', () => {
  const integrity = assessDeclaredPrice(40000, null, [{ price: 10000 }]);

  assert.equal(integrity.isSuspicious, true);
});

test('matches Shopee results by normalized query tokens', () => {
  assert.equal(isSimilarProduct('Bàn phím cơ', 'Bàn phím cơ DareU EK87'), true);
  assert.equal(isSimilarProduct('Bàn phím cơ', 'Chuột không dây'), false);
});

test('reports Shopee login or traffic verification instead of an empty result', () => {
  assert.throws(
    () => assertShopeeSearchAvailable('https://shopee.vn/verify/traffic/error', 'Login Required'),
    /API Shopee được cấp quyền/
  );
});

test('recognizes Playwright navigation races for a controlled retry', () => {
  assert.equal(isNavigationContextError(new Error('Execution context was destroyed, most likely because of a navigation.')), true);
  assert.equal(isNavigationContextError(new Error('Timeout 30000ms exceeded.')), false);
});

test('calculates multi-factor modifiers and dual pricing correctly', async () => {
  const { calculateMultiFactors, suggestPrice } = require('../services/priceService');

  const factors = calculateMultiFactors({
    accessories: 'fullbox',
    warranty: 'over_6m',
    techCondition: 'modded'
  });

  // 1.05 * 1.08 * 1.05 = ~1.191
  assert.ok(factors.multiplier >= 1.18 && factors.multiplier <= 1.20, `Expected multiplier around 1.19, got ${factors.multiplier}`);
  assert.ok(factors.summary.includes('Fullbox'));
  assert.ok(factors.summary.includes('Bảo hành > 6T'));

  const result = await suggestPrice({
    category: 'Bàn phím cơ',
    originalPrice: 1000000,
    conditionResult: { overall_condition_percent: 90 },
    productInfo: {
      name: 'Test Keyboard',
      category: 'Bàn phím cơ',
      accessories: 'fullbox',
      warranty: 'over_6m',
      techCondition: 'stock'
    },
    marketProducts: [
      { price: 900000 },
      { price: 1000000 },
      { price: 1100000 }
    ]
  });

  assert.ok(result.p2pPrice, 'Result should have p2pPrice object');
  assert.ok(result.instantBuyPrice, 'Result should have instantBuyPrice object');
  assert.ok(result.instantBuyPrice.suggested < result.p2pPrice.suggested, 'Instant buy price should be discounted compared to P2P price');
  assert.equal(result.instantBuyPrice.suggested, Math.round((result.p2pPrice.suggested * 0.82) / 1000) * 1000);
  assert.ok(result.valuationBreakdown, 'Result should have valuationBreakdown object');
  assert.ok(Array.isArray(result.valuationBreakdown.items), 'Valuation breakdown should contain items array');
  assert.ok(result.valuationBreakdown.items.length >= 3, 'Valuation breakdown should have base, condition and accessories');
});