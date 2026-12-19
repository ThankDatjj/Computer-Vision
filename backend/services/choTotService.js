// services/choTotService.js — Tra cứu sản phẩm đã qua sử dụng từ Chợ Tốt (C2C / 2nd hand)
const { saveMarketProducts, findFreshMarketProducts, findAllMarketProducts } = require('../db/priceDatabase');

const CHOTOT_API_TEMPLATE = process.env.CHOTOT_SEARCH_URL_TEMPLATE || 'https://gateway.chotot.com/v1/public/ad-listing?q={query}&limit=20';
const DEFAULT_TTL_MS = 6 * 60 * 60 * 1000; // 6 tiếng cache

const NEGATIVE_ACCESSORY_KEYWORDS = [
  'op lung', 'cuong luc', 'dan man hinh', 'dan lung', 'bao da', 'day deo',
  'day sac', 'cap sac', 'cu sac', 'hop dung', 'tui chong soc', 'skin',
  'switch le', 'keycap le', 'nut ban phim', 'mo hinh', 'xac may', 'linh kien'
];

async function findChoTotProducts(query) {
  const normalizedQuery = normalizeText(query);
  const isAccessorySearch = NEGATIVE_ACCESSORY_KEYWORDS.some(kw => normalizedQuery.includes(kw));

  // 1. Kiểm tra cache trong SQLite
  const cached = await findFreshMarketProducts(query, 'chotot', Date.now() - DEFAULT_TTL_MS);
  const freshCache = cached.filter(p => isSimilarProduct(query, p.name));
  if (freshCache.length) return freshCache;

  let liveError = null;
  try {
    const url = CHOTOT_API_TEMPLATE.replace('{query}', encodeURIComponent(query));
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        'Accept': 'application/json, text/plain, */*'
      },
      signal: AbortSignal.timeout(8000)
    });

    if (!response.ok) {
      throw new Error(`Chợ Tốt API phản hồi mã lỗi HTTP ${response.status}`);
    }

    const data = await response.json().catch(() => ({}));
    const rawAds = Array.isArray(data.ads) ? data.ads : [];

    const products = rawAds
      .filter(ad => {
        const price = Number(ad.price);
        if (!Number.isFinite(price) || price < 20000) return false; // Lọc bỏ tin 0đ, quà tặng, giá ảo
        const name = ad.subject || '';
        if (!isSimilarProduct(query, name)) return false;

        // Lọc phụ kiện nếu tìm kiếm là thiết bị chính
        if (!isAccessorySearch) {
          const normName = normalizeText(name);
          const isAccessory = NEGATIVE_ACCESSORY_KEYWORDS.some(kw => normName.includes(kw));
          if (isAccessory) return false;
        }
        return true;
      })
      .slice(0, 15)
      .map(ad => ({
        source: 'chotot',
        name: ad.subject,
        price: Number(ad.price),
        imageUrl: ad.image || null,
        productUrl: ad.list_id ? `https://www.chotot.com/${ad.list_id}.htm` : `https://www.chotot.com/mua-ban?q=${encodeURIComponent(query)}`,
        region: ad.region_name || null,
        fetchedAt: new Date().toISOString()
      }));

    if (products.length) {
      await saveMarketProducts(products);
      return products;
    }
  } catch (err) {
    liveError = err;
    console.warn(`[choTotService] Không thể gọi Chợ Tốt API (${err.message}). Đang tìm kiếm trong dữ liệu có sẵn...`);
  }

  // 2. Fallback: tìm trong toàn bộ dữ liệu market_products đã lưu
  const allStored = await findAllMarketProducts('chotot');
  const storedMatches = allStored.filter(p => isSimilarProduct(query, p.name));
  if (storedMatches.length) return storedMatches;

  if (liveError) throw liveError;
  return [];
}

function isSimilarProduct(query, name) {
  const queryTokens = normalizeText(query).split(/\s+/).filter(Boolean);
  const productTokens = new Set(normalizeText(name).split(/\s+/).filter(Boolean));
  if (!queryTokens.length) return false;

  // Nếu query có model đặc thù chứa số (ví dụ: f75, hi75c, 13, 9300), bắt buộc phải khớp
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
  findChoTotProducts,
  isSimilarProduct,
  normalizeText
};
