const assert = require('node:assert/strict');
const test = require('node:test');

const { getBasePriceRange } = require('../db/priceDatabase');
const { findShopeeProducts } = require('../services/shopeeService');
const { calculateMarketBasedPrice } = require('../services/priceService');

test('retrieves base price range for Bàn phím cơ category', async () => {
  const base = await getBasePriceRange('Bàn phím cơ');
  assert.ok(base);
  assert.equal(base.min, 400000);
  assert.equal(base.max, 3500000);
});

test('finds seeded market products for AULA F75 offline', async () => {
  const products = await findShopeeProducts('Bàn phím cơ AULA F75');
  assert.ok(products.length >= 4, `Expected at least 4 products, got ${products.length}`);
  const hasAula = products.every(p => /aula/i.test(p.name));
  assert.equal(hasAula, true);
});

test('finds seeded market products for LEOBOG HI75C PRO offline', async () => {
  const products = await findShopeeProducts('LEOBOG HI75C PRO');
  assert.ok(products.length >= 3, `Expected at least 3 products, got ${products.length}`);
  const hasLeobog = products.every(p => /leobog/i.test(p.name));
  assert.equal(hasLeobog, true);
});

test('calculates reasonable condition price for AULA F75 like-new', async () => {
  const products = await findShopeeProducts('Bàn phím cơ AULA F75');
  const price = calculateMarketBasedPrice(products, { overall_condition_percent: 98 });
  assert.ok(price >= 700000 && price <= 1100000, `Price ${price} should be between 700k and 1.1M`);
});

test('finds seeded market products for RK R75 and Keychron K2 offline', async () => {
  const rkProducts = await findShopeeProducts('Bàn phím cơ RK R75');
  assert.ok(rkProducts.length >= 2, `Expected at least 2 RK products, got ${rkProducts.length}`);

  const keychronProducts = await findShopeeProducts('Keychron K2');
  assert.ok(keychronProducts.length >= 1, `Expected at least 1 Keychron product, got ${keychronProducts.length}`);
});

test('finds seeded market products for Laptop Dell XPS 13 and iPhone 13 128GB offline', async () => {
  const dellProducts = await findShopeeProducts('Laptop Dell XPS 13');
  assert.ok(dellProducts.length >= 2, `Expected at least 2 Dell XPS products, got ${dellProducts.length}`);
  const hasDell = dellProducts.every(p => /dell/i.test(p.name));
  assert.equal(hasDell, true);

  const iphoneProducts = await findShopeeProducts('iPhone 13 128GB');
  assert.ok(iphoneProducts.length >= 2, `Expected at least 2 iPhone 13 products, got ${iphoneProducts.length}`);
  const hasIphone = iphoneProducts.every(p => /iphone/i.test(p.name));
  assert.equal(hasIphone, true);
});
