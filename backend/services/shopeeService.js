// Lấy sản phẩm từ trang tìm kiếm Shopee bằng trình duyệt và cache vào SQLite.

const { saveMarketProducts, findFreshMarketProducts, findAllMarketProducts } = require('../db/priceDatabase');
const { getShopeeContext } = require('./shopeeBrowser');

const DEFAULT_TTL_MS = 6 * 60 * 60 * 1000;
const DEFAULT_SEARCH_URL = 'https://shopee.vn/search?keyword={query}';

async function findShopeeProducts(query) {
  const template = process.env.SHOPEE_SEARCH_URL_TEMPLATE || DEFAULT_SEARCH_URL;
  const cached = await findFreshMarketProducts(query, 'shopee', Date.now() - DEFAULT_TTL_MS);
  const freshCache = cached.filter(product => isSimilarProduct(query, product.name));
  if (freshCache.length) return freshCache;

  let liveError = null;
  try {
    const url = template.replace('{query}', encodeURIComponent(query));
    const products = await extractRenderedProducts(url);
    const marketProducts = products
      .filter(product => isSimilarProduct(query, product.name) && Number(product.price) >= 1000)
      .slice(0, 20)
      .map((product, index) => ({
        source: 'shopee',
        name: product.name,
        price: Number(product.price),
        imageUrl: product.imageUrl || null,
        productUrl: product.productUrl || `${url}#product-${index + 1}`,
        fetchedAt: new Date().toISOString()
      }));

    if (marketProducts.length) {
      await saveMarketProducts(marketProducts);
      return marketProducts;
    }
  } catch (err) {
    liveError = err;
    console.warn(`[shopeeService] Không thể cào trực tiếp từ Shopee (${err.message}). Đang tìm kiếm trong dữ liệu thị trường có sẵn...`);
  }

  // Fallback: Tìm trong toàn bộ dữ liệu market_products đã lưu trong database (kể cả dữ liệu seed)
  const allStored = await findAllMarketProducts('shopee');
  const storedMatches = allStored.filter(product => isSimilarProduct(query, product.name));
  if (storedMatches.length) {
    return storedMatches;
  }

  if (liveError) throw liveError;
  return [];
}

async function extractRenderedProducts(url) {
  const context = await getShopeeContext();
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(3000);
    const products = await readProductsWithNavigationRetry(page);
    if (!products.length) {
      throw new Error('Shopee không trả về danh sách sản phẩm cho trình duyệt tự động. Có thể trang đang yêu cầu xác minh hoặc chặn truy cập; cần dùng API Shopee được cấp quyền.');
    }
    return products;
  } finally {
    await page.close();
  }
}

async function readProductsWithNavigationRetry(page) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const pageText = await page.locator('body').innerText();
      assertShopeeSearchAvailable(page.url(), pageText);

      let products = await page.locator('[data-sqe="item"]').evaluateAll(cards => cards.map(card => {
        const link = card.querySelector('a[href*="-i."]') || card.querySelector('a[href]');
        const nameElement = card.querySelector('[data-sqe="name"]');
        const name = nameElement?.innerText?.trim()
          || card.querySelector('img[alt]')?.alt?.trim()
          || (card.innerText || '').split('\n').map(line => line.trim()).find(line => line.length > 5);
        const priceText = card.querySelector('[data-sqe="price"]')?.innerText || card.innerText || '';
        const priceMatch = priceText.match(/(?:₫|đ|vnd)\s*([\d.,]+)|([\d.,]+)\s*(?:₫|đ|vnd)/i);
        const rawPrice = priceMatch?.[1] || priceMatch?.[2];
        return {
          name,
          price: rawPrice ? Number(rawPrice.replace(/[.,]/g, '')) : NaN,
          imageUrl: card.querySelector('img')?.src || null,
          productUrl: link?.href || null
        };
      }));

      if (!products.length) {
        products = await page.locator('a[href*="-i."]').evaluateAll(anchors => anchors.map(anchor => {
          const text = anchor.innerText || '';
          const priceMatch = text.match(/(?:₫|đ|vnd)\s*([\d.,]+)|([\d.,]+)\s*(?:₫|đ|vnd)/i);
          const rawPrice = priceMatch?.[1] || priceMatch?.[2];
          const lines = text.split('\n').map(line => line.trim()).filter(Boolean);
          return {
            name: lines.find(line => line.length > 5 && !/(?:₫|đ|vnd)/i.test(line)),
            price: rawPrice ? Number(rawPrice.replace(/[.,]/g, '')) : NaN,
            imageUrl: anchor.querySelector('img')?.src || null,
            productUrl: anchor.href
          };
        }));
      }

      return products.filter(product => product.name && Number.isFinite(product.price) && product.price >= 1000);
    } catch (error) {
      if (!isNavigationContextError(error)) throw error;
      if (attempt === 1) {
        throw new Error('Shopee liên tục điều hướng khi đang tải kết quả. Hãy thử lại; nếu vẫn gặp lỗi, cần dùng API Shopee được cấp quyền.');
      }

      await page.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(1500);
    }
  }
  return [];
}

function isNavigationContextError(error) {
  return /execution context was destroyed|frame was detached|most likely because of a navigation/i.test(error?.message || '');
}

function assertShopeeSearchAvailable(url, pageText) {
  if (/\/verify\/traffic\/error/i.test(url) || /login required|not logged in yet|yêu cầu đăng nhập/i.test(pageText)) {
    throw new Error('Shopee yêu cầu đăng nhập hoặc xác minh truy cập; cần dùng API Shopee được cấp quyền.');
  }
}

function isSimilarProduct(query, name) {
  const queryTokens = normalizeText(query).split(/\s+/).filter(Boolean);
  const productTokens = new Set(normalizeText(name).split(/\s+/).filter(Boolean));
  if (!queryTokens.length) return false;

  // Nếu query có chứa mã model có số (ví dụ: f75, hi75c, 14, 15), mã đó bắt buộc phải có trong sản phẩm
  const modelTokens = queryTokens.filter(token => /\d/.test(token));
  if (modelTokens.length > 0) {
    const hasModelMatch = modelTokens.some(token => productTokens.has(token));
    if (!hasModelMatch) return false;
  }

  const matchingTokens = queryTokens.filter(token => productTokens.has(token)).length;
  return matchingTokens >= Math.ceil(queryTokens.length * 0.6);
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

module.exports = { findShopeeProducts, isSimilarProduct, assertShopeeSearchAvailable, isNavigationContextError };