const assert = require('node:assert/strict');
const test = require('node:test');

const { calculateHybridMarketPrice, suggestPrice } = require('../services/priceService');
const { isSimilarProduct: isSimilarChoTot } = require('../services/choTotService');
const { isSimilarProduct: isSimilarWss } = require('../services/webSoSanhService');

test('isSimilarProduct detects matching models and rejects mismatches', () => {
  assert.equal(isSimilarChoTot('Bàn phím cơ AULA F75', 'Bàn phím AULA F75 Trắng'), true);
  assert.equal(isSimilarChoTot('AULA F75', 'AULA F87 Pro'), false); // khác mã model số
  assert.equal(isSimilarChoTot('iPhone 13 128GB', 'Apple iPhone 13 128GB VN/A'), true);
  assert.equal(isSimilarChoTot('iPhone 13', 'iPhone 14 Pro Max'), false);

  assert.equal(isSimilarWss('LEOBOG HI75C PRO', 'Bàn phím nhôm LEOBOG Hi75 Pro'), true);
  assert.equal(isSimilarWss('Dell XPS 13', 'Dell XPS 15 9520'), false);
});

test('calculateHybridMarketPrice caps used price below brand new price', () => {
  const brandNew = [{ price: 1000000 }]; // Giá mới 1.000.000 đ
  const used = [{ price: 950000 }];      // Chợ Tốt rao ảo 950.000 đ

  const price = calculateHybridMarketPrice({
    brandNewProducts: brandNew,
    usedMarketProducts: used,
    conditionResult: { overall_condition_percent: 98 },
    factorBreakdown: { multiplier: 1.05 }
  });

  // Giá không được vượt quá 90% giá máy mới (900.000 đ)
  assert.ok(price <= 900000, `Expected price <= 900000, got ${price}`);
});

test('calculateHybridMarketPrice gives premium for like-new condition over average used price', () => {
  const brandNew = [{ price: 1000000 }]; // Giá mới 1.000.000 đ
  const used = [{ price: 600000 }];      // Chợ Tốt trung bình 600.000 đ

  const priceLikeNew = calculateHybridMarketPrice({
    brandNewProducts: brandNew,
    usedMarketProducts: used,
    conditionResult: { overall_condition_percent: 98 },
    factorBreakdown: { multiplier: 1.0 }
  });

  const priceScratched = calculateHybridMarketPrice({
    brandNewProducts: brandNew,
    usedMarketProducts: used,
    conditionResult: { overall_condition_percent: 65 },
    factorBreakdown: { multiplier: 1.0 }
  });

  assert.ok(priceLikeNew > 600000, `Like-new price (${priceLikeNew}) should be higher than used average (600000)`);
  assert.ok(priceScratched < 600000, `Scratched price (${priceScratched}) should be lower than used average (600000)`);
  assert.ok(priceLikeNew > priceScratched, 'Like-new price must be higher than scratched price');
});

test('suggestPrice includes both brand-new reference and used reference when available', async () => {
  const result = await suggestPrice({
    category: 'Bàn phím cơ',
    productInfo: { name: 'AULA F75', category: 'Bàn phím cơ' },
    conditionResult: { overall_condition_percent: 95 },
    brandNewProducts: [{ price: 890000, source: 'websosanh', name: 'AULA F75 Mới 100%' }],
    usedMarketProducts: [{ price: 630000, source: 'chotot', name: 'AULA F75 Cũ 99%' }]
  });

  assert.ok(result.brandNewReference, 'Should include brandNewReference');
  assert.equal(result.brandNewReference.averagePrice, 890000);
  assert.equal(result.brandNewReference.source, 'websosanh');

  assert.ok(result.usedReference, 'Should include usedReference');
  assert.equal(result.usedReference.averagePrice, 630000);
  assert.equal(result.usedReference.source, 'chotot');

  assert.ok(result.suggestedPrice >= 600000 && result.suggestedPrice <= 800000);
  assert.ok(result.valuationBreakdown.anchorLabel.includes('Websosanh'));
});
