const assert = require('node:assert/strict');
const test = require('node:test');

const {
  calculateLiquidationPrices,
  getFallbackIdentification,
  identifyProductFromImages
} = require('../services/autoIdentifyService');

test('getFallbackIdentification returns structured candidate data without crashing', () => {
  const fallback = getFallbackIdentification();
  assert.ok(fallback.detectedName, 'detectedName should not be empty');
  assert.ok(fallback.category, 'category should be defined');
  assert.ok(Array.isArray(fallback.candidateAlternatives), 'candidateAlternatives should be an array');
  assert.ok(fallback.candidateAlternatives.length > 0, 'candidateAlternatives should have options');
  assert.equal(fallback.source, 'heuristic_fallback');
});

test('calculateLiquidationPrices calculates 3 hierarchical tiers (instantCash < fairMarket < optimistic)', () => {
  const brandNew = [{ price: 1200000 }];
  const used = [{ price: 750000 }, { price: 800000 }, { price: 700000 }];

  const result = calculateLiquidationPrices({
    name: 'Bàn phím cơ AULA F75',
    category: 'Bàn phím cơ',
    conditionPercent: 92,
    brandNewProducts: brandNew,
    usedMarketProducts: used
  });

  const tiers = result.pricingTiers;
  assert.ok(tiers.instantCash.price > 0, 'instantCash price should be positive');
  assert.ok(tiers.fairMarket.price > 0, 'fairMarket price should be positive');
  assert.ok(tiers.optimistic.price > 0, 'optimistic price should be positive');

  // Kiểm tra trật tự logic: Thu mua nhanh < Giá thanh lý đề xuất < Giá đăng bán tối đa
  assert.ok(
    tiers.instantCash.price < tiers.fairMarket.price,
    `instantCash (${tiers.instantCash.price}) should be less than fairMarket (${tiers.fairMarket.price})`
  );
  assert.ok(
    tiers.fairMarket.price < tiers.optimistic.price,
    `fairMarket (${tiers.fairMarket.price}) should be less than optimistic (${tiers.optimistic.price})`
  );

  // Mẫu bài đăng thanh lý tự động
  assert.ok(result.postTemplate.includes('AULA F75'), 'Post template should include product name');
  assert.ok(result.postTemplate.includes('92%'), 'Post template should mention condition percentage');
  assert.ok(result.postTemplate.includes(tiers.fairMarket.price.toLocaleString('vi-VN')), 'Post template should include fair market price');
});

test('calculateLiquidationPrices rewards high condition (like-new) over degraded condition', () => {
  const used = [{ price: 800000 }];

  const likeNewResult = calculateLiquidationPrices({
    name: 'Logitech G102',
    category: 'Chuột máy tính',
    conditionPercent: 98,
    usedMarketProducts: used
  });

  const scratchedResult = calculateLiquidationPrices({
    name: 'Logitech G102',
    category: 'Chuột máy tính',
    conditionPercent: 65,
    usedMarketProducts: used
  });

  assert.ok(
    likeNewResult.pricingTiers.fairMarket.price > scratchedResult.pricingTiers.fairMarket.price,
    'Like-new condition should produce higher fair market price than scratched condition'
  );
});

test('identifyProductFromImages handles empty image array with error', async () => {
  await assert.rejects(
    async () => {
      await identifyProductFromImages([]);
    },
    { message: /Cần cung cấp ít nhất một ảnh/ }
  );
});
