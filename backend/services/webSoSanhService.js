// services/webSoSanhService.js — Tra cứu giá sản phẩm MỚI 100% trên thị trường (Anchor Price)
// Nguồn chính: Websosanh.vn (quét tổng hợp TMĐT). Dự phòng: Tiki.vn API.

const cheerio = require('cheerio');
const { saveMarketProducts, findFreshMarketProducts, findAllMarketProducts } = require('../db/priceDatabase');

const DEFAULT_TTL_MS = 6 * 60 * 60 * 1000; // 6 tiếng cache
const NEGATIVE_ACCESSORY_KEYWORDS = [
  'op lung', 'cuong luc', 'dan man hinh', 'dan lung', 'bao da', 'day deo',
  'day sac', 'cap sac', 'cu sac', 'hop dung', 'tui chong soc', 'skin',
  'switch le', 'keycap le', 'nut ban phim', 'mo hinh', 'xac may', 'linh kien'
];

async function findBrandNewProducts(query) {
  const normalizedQuery = normalizeText(query);
  const isAccessorySearch = NEGATIVE_ACCESSORY_KEYWORDS.some(kw => normalizedQuery.includes(kw));

  // 1. Kiểm tra cache trong SQLite (websosanh hoặc tiki)
  const cachedWss = await findFreshMarketProducts(query, 'websosanh', Date.now() - DEFAULT_TTL_MS);
  const freshWss = cachedWss.filter(p => isSimilarProduct(query, p.name));
  if (freshWss.length) return freshWss;

  const cachedTiki = await findFreshMarketProducts(query, 'tiki', Date.now() - DEFAULT_TTL_MS);
  const freshTiki = cachedTiki.filter(p => isSimilarProduct(query, p.name));
  if (freshTiki.length) return freshTiki;

  // 2. Thử lấy giá từ Websosanh.vn
  try {
    const wssResults = await scrapeWebSoSanh(query, isAccessorySearch);
    if (wssResults.length) {
      await saveMarketProducts(wssResults);
      return wssResults;
    }
  } catch (err) {
    console.warn(`[webSoSanhService] Lỗi khi tra cứu Websosanh (${err.message}), thử dự phòng qua Tiki...`);
  }

  // 3. Fallback sang Tiki API nếu Websosanh không có kết quả
  try {
    const tikiResults = await fetchTikiProducts(query, isAccessorySearch);
    if (tikiResults.length) {
      await saveMarketProducts(tikiResults);
      return tikiResults;
    }
  } catch (err) {
    console.warn(`[webSoSanhService] Lỗi khi gọi Tiki API (${err.message})`);
  }

  // 4. Fallback cuối cùng: tìm trong cơ sở dữ liệu đã lưu
  const storedWss = await findAllMarketProducts('websosanh');
  const storedMatches = storedWss.filter(p => isSimilarProduct(query, p.name));
  if (storedMatches.length) return storedMatches;

  const storedTiki = await findAllMarketProducts('tiki');
  const storedTikiMatches = storedTiki.filter(p => isSimilarProduct(query, p.name));
  if (storedTikiMatches.length) return storedTikiMatches;

  return [];
}

async function scrapeWebSoSanh(query, isAccessorySearch) {
  const slug = encodeURIComponent(query).replace(/%20/g, '+');
  const url = `https://websosanh.vn/s/${slug}.htm`;

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'vi,en;q=0.9'
    },
    signal: AbortSignal.timeout(8000)
  });

  if (!response.ok) {
    throw new Error(`Websosanh trả về status ${response.status}`);
  }

  const html = await response.text();
  const $ = cheerio.load(html);
  const results = [];

  $('.product-single, .product-item, .list-product li, [class*="product-single"]').each((i, el) => {
    const titleEl = $(el).find('.product-single-name a, h2.product-single-name a, h2 a, h3 a, a.product-title, .title a').first();
    let name = titleEl.text().trim() || titleEl.attr('title') || $(el).find('img[alt]').attr('alt') || '';
    name = name.trim();

    const priceEl = $(el).find('.product-single-price, .product-price, .price').first();
    const rawPriceText = priceEl.text().trim();
    const priceDigits = rawPriceText.replace(/[^\d]/g, '');
    const price = priceDigits ? Number(priceDigits) : NaN;

    if (!name || !Number.isFinite(price) || price < 30000) return;
    if (!isSimilarProduct(query, name)) return;

    if (!isAccessorySearch) {
      const normName = normalizeText(name);
      const isAccessory = NEGATIVE_ACCESSORY_KEYWORDS.some(kw => normName.includes(kw));
      if (isAccessory) return;
    }

    let productUrl = titleEl.attr('href') || $(el).find('a').first().attr('href') || url;
    if (productUrl.startsWith('/')) {
      productUrl = `https://websosanh.vn${productUrl}`;
    }

    const imageUrl = $(el).find('img').first().attr('src')
      || $(el).find('img').first().attr('data-src')
      || null;

    const merchant = $(el).find('.merchant-name, .merchant').first().text().trim() || 'Cửa hàng trực tuyến';

    results.push({
      source: 'websosanh',
      name,
      price,
      imageUrl,
      productUrl,
      merchant,
      fetchedAt: new Date().toISOString()
    });
  });

  return results.slice(0, 15);
}

async function fetchTikiProducts(query, isAccessorySearch) {
  const url = `https://tiki.vn/api/v2/products?q=${encodeURIComponent(query)}&limit=15`;
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Accept': 'application/json'
    },
    signal: AbortSignal.timeout(8000)
  });

  if (!response.ok) {
    throw new Error(`Tiki API trả về status ${response.status}`);
  }

  const data = await response.json().catch(() => ({}));
  const rawList = Array.isArray(data.data) ? data.data : [];

  return rawList
    .filter(item => {
      const price = Number(item.price);
      if (!Number.isFinite(price) || price < 30000) return false;
      const name = item.name || '';
      if (!isSimilarProduct(query, name)) return false;

      if (!isAccessorySearch) {
        const normName = normalizeText(name);
        const isAccessory = NEGATIVE_ACCESSORY_KEYWORDS.some(kw => normName.includes(kw));
        if (isAccessory) return false;
      }
      return true;
    })
    .slice(0, 15)
    .map(item => ({
      source: 'tiki',
      name: item.name,
      price: Number(item.price),
      originalPrice: item.original_price ? Number(item.original_price) : Number(item.price),
      imageUrl: item.thumbnail_url || null,
      productUrl: item.url_path ? `https://tiki.vn/${item.url_path}` : `https://tiki.vn/search?q=${encodeURIComponent(query)}`,
      seller: item.seller_name || 'Tiki',
      fetchedAt: new Date().toISOString()
    }));
}

function isSimilarProduct(query, name) {
  const queryTokens = normalizeText(query).split(/\s+/).filter(Boolean);
  const productTokens = new Set(normalizeText(name).split(/\s+/).filter(Boolean));
  if (!queryTokens.length) return false;

  const modelTokens = queryTokens.filter(token => /\d/.test(token));
  if (modelTokens.length > 0) {
    const hasModelMatch = modelTokens.some(token => {
      if (productTokens.has(token)) return true;
      const digits = token.replace(/\D/g, '');
      if (!digits) return false;
      return Array.from(productTokens).some(pt => {
        const ptDigits = pt.replace(/\D/g, '');
        return ptDigits === digits && (pt.includes(token.slice(0, 2)) || token.includes(pt.slice(0, 2)));
      });
    });
    if (!hasModelMatch) return false;
  }

  const matchingTokens = queryTokens.filter(token => productTokens.has(token)).length;
  return matchingTokens >= Math.ceil(queryTokens.length * 0.55);
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

module.exports = {
  findBrandNewProducts,
  scrapeWebSoSanh,
  fetchTikiProducts,
  isSimilarProduct,
  normalizeText
};
