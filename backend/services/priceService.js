// services/priceService.js — Định giá sản phẩm dựa trên 2 nguồn tham chiếu:
// 1. Giá mới 100% thị trường (Websosanh / Tiki / Shopee) làm MỐC NEO (Anchor Price)
// 2. Giá giao dịch đồ cũ thực tế (Chợ Tốt C2C) làm MỐC SO SÁNH (Benchmark)
// Kết hợp độ mới từ YOLOv8 và các yếu tố phụ kiện, bảo hành, thời gian sử dụng.

const { getBasePriceRange } = require('../db/priceDatabase');
const { createChatCompletion } = require('./openaiService');

async function suggestPrice({
  category,
  originalPrice,
  conditionResult,
  productInfo = {},
  marketProducts = [], // Tương thích ngược (Shopee)
  marketLookupError = null,
  brandNewProducts = [], // Nguồn giá mới 100% (Websosanh / Tiki)
  usedMarketProducts = [] // Nguồn giá đồ cũ (Chợ Tốt)
}) {
  const base = await getBasePriceRange(category);

  // Nếu không truyền brandNewProducts mà có marketProducts (Shopee), dùng làm giá mới
  const effectiveBrandNew = brandNewProducts.length > 0 ? brandNewProducts : marketProducts;
  const effectiveUsed = usedMarketProducts;

  const allMarketCombined = [...effectiveBrandNew, ...effectiveUsed];
  const hasMarketData = allMarketCombined.length > 0;
  const priceIntegrity = assessDeclaredPrice(originalPrice, base, effectiveBrandNew.length ? effectiveBrandNew : allMarketCombined);
  const pricingProductInfo = { ...productInfo, originalPrice: hasMarketData ? null : originalPrice };

  // Tính hệ số đa yếu tố (Multi-Factor Multipliers)
  const factorBreakdown = calculateMultiFactors(productInfo);

  // 1. Tính giá theo thuật toán Hybrid toán học
  const hybridCalculatedPrice = calculateHybridMarketPrice({
    brandNewProducts: effectiveBrandNew,
    usedMarketProducts: effectiveUsed,
    conditionResult,
    factorBreakdown
  });

  // 2. Định giá qua AI (OpenAI LLM nếu có cấu hình)
  let aiResult = null;
  try {
    aiResult = await createChatCompletion([{
      role: 'user',
      content: `Bạn là chuyên gia thẩm định và định giá đồ cũ công nghệ tại Việt Nam.
Định giá sản phẩm dựa trên thông tin, kết quả quét khuyết điểm ngoại quan từ YOLOv8, giá thị trường máy mới và giá giao dịch đồ cũ.
Chỉ trả về JSON object hợp lệ, không markdown:
{
  "suggestedPrice": số nguyên VNĐ,
  "priceRange": {"min": số nguyên VNĐ, "max": số nguyên VNĐ},
  "basis": "giải thích ngắn gọn logic định giá bằng tiếng Việt",
  "note": "lưu ý ngắn gọn cho người mua/bán"
}

Thông tin sản phẩm: ${JSON.stringify(pricingProductInfo)}
Yếu tố phụ kiện & bảo hành: ${JSON.stringify(factorBreakdown)}
Kết quả tình trạng ngoại quan (YOLO): ${JSON.stringify(conditionResult)}
Giá tham chiếu sản phẩm MỚI 100% (Websosanh / Sàn TMĐT): ${JSON.stringify(effectiveBrandNew.length ? effectiveBrandNew.slice(0, 5) : 'không có')}
Giá tham chiếu đồ CŨ ĐÃ QUA SỬ DỤNG (Chợ Tốt): ${JSON.stringify(effectiveUsed.length ? effectiveUsed.slice(0, 5) : 'không có')}
Khoảng giá nền danh mục trong CSDL: ${JSON.stringify(base || 'không có')}
Kết quả kiểm tra giá người bán tự khai: ${JSON.stringify(priceIntegrity)}

QUY TẮC:
- Nếu có giá máy mới (Websosanh) và giá máy cũ (Chợ Tốt), hãy định giá dựa trên mức giá đồ cũ thực tế của Chợ Tốt và điều chỉnh theo % ngoại hình của YOLO. Giá đồ cũ không được vượt quá 90% giá máy mới.
- Tuyệt đối không dùng giá người bán tự khai nếu đã có dữ liệu thị trường thực tế.`
    }], 2000);
  } catch (err) {
    console.warn('[priceService] OpenAI không phản hồi văn bản, chuyển sang định giá dự phòng tự động:', err.message);
  }

  let suggestedPrice = toRoundedPrice(aiResult?.suggestedPrice);
  let min = toRoundedPrice(aiResult?.priceRange?.min);
  let max = toRoundedPrice(aiResult?.priceRange?.max);

  if (!suggestedPrice || !min || !max || min > max) {
    const condition = Math.max(0.4, Math.min(1.0, (Number(conditionResult?.overall_condition_percent) || 80) / 100));
    const combinedFactor = Math.max(0.3, Math.min(1.2, condition * factorBreakdown.multiplier));

    if (hybridCalculatedPrice) {
      suggestedPrice = hybridCalculatedPrice;
    } else if (originalPrice) {
      suggestedPrice = toRoundedPrice(Number(originalPrice) * combinedFactor);
    } else if (base) {
      suggestedPrice = toRoundedPrice(((base.min + base.max) / 2) * combinedFactor);
    } else {
      suggestedPrice = 500000;
    }
    min = toRoundedPrice(suggestedPrice * 0.85);
    max = toRoundedPrice(suggestedPrice * 1.15);
  }

  const p2pSuggested = hybridCalculatedPrice || suggestedPrice;
  const p2pMin = hybridCalculatedPrice ? toRoundedPrice(hybridCalculatedPrice * 0.85) : min;
  const p2pMax = hybridCalculatedPrice ? toRoundedPrice(hybridCalculatedPrice * 1.1) : max;

  // Tính 2 mức giá:
  // 1. p2pPrice: Giá tự đăng bán (Chợ Tốt / Facebook)
  // 2. instantBuyPrice: UniMart thu mua ngay (chiết khấu 18% rủi ro & chi phí lưu kho)
  const instantBuyPrice = toRoundedPrice(p2pSuggested * 0.82);

  // Tính mốc neo hiển thị bảng chiết tính
  const brandNewPrices = effectiveBrandNew.map(p => Number(p.price)).filter(p => Number.isFinite(p) && p > 0);
  const usedPrices = effectiveUsed.map(p => Number(p.price)).filter(p => Number.isFinite(p) && p > 0);
  const brandNewAverage = brandNewPrices.length ? Math.round(brandNewPrices.reduce((a, b) => a + b, 0) / brandNewPrices.length) : null;
  const usedAverage = usedPrices.length ? Math.round(usedPrices.reduce((a, b) => a + b, 0) / usedPrices.length) : null;

  const anchorPrice = brandNewAverage || usedAverage || (originalPrice ? Number(originalPrice) : (base ? Math.round((base.min + base.max) / 2) : p2pSuggested));
  const anchorLabel = brandNewAverage
    ? 'Giá thị trường máy mới 100% (Websosanh)'
    : (usedAverage
      ? 'Giá tham chiếu đồ cũ (Chợ Tốt)'
      : (originalPrice ? 'Giá mua ban đầu khai báo' : 'Khoảng giá chuẩn theo phân khúc'));

  const valuationBreakdown = createValuationBreakdown({
    anchorPrice,
    anchorLabel,
    conditionPercent: Number(conditionResult?.overall_condition_percent) || 80,
    productInfo,
    p2pSuggested,
    instantBuyPrice
  });

  // Tạo câu giải thích cơ sở định giá
  let basisText = aiResult?.basis;
  if (!basisText) {
    if (brandNewAverage && usedAverage) {
      basisText = `Kết hợp mốc giá máy mới trên Websosanh (${brandNewAverage.toLocaleString('vi-VN')} đ) và giá đồ cũ Chợ Tốt (${usedAverage.toLocaleString('vi-VN')} đ), hiệu chỉnh theo điểm thẩm định ngoại quan AI (${conditionResult?.overall_condition_percent || 80}%) và ${factorBreakdown.summary}.`;
    } else if (usedAverage) {
      basisText = `Dựa trên giá giao dịch đồ cũ thực tế từ Chợ Tốt (~${usedAverage.toLocaleString('vi-VN')} đ) kết hợp điểm ngoại quan ${conditionResult?.overall_condition_percent || 80}% và ${factorBreakdown.summary}.`;
    } else if (brandNewAverage) {
      basisText = `Dựa trên giá sản phẩm mới trên thị trường (~${brandNewAverage.toLocaleString('vi-VN')} đ), khấu hao theo ngoại quan ${conditionResult?.overall_condition_percent || 80}% và ${factorBreakdown.summary}.`;
    } else if (originalPrice) {
      basisText = `Giá mua ban đầu điều chỉnh theo tình trạng ngoại hình AI và phụ kiện/bảo hành (${factorBreakdown.summary}).`;
    } else {
      basisText = 'Kết quả phân tích tình trạng và khoảng giá nền theo danh mục.';
    }
  }

  return {
    suggestedPrice: p2pSuggested,
    priceRange: { min: p2pMin, max: Math.max(p2pMin, p2pMax) },
    p2pPrice: {
      suggested: p2pSuggested,
      min: p2pMin,
      max: Math.max(p2pMin, p2pMax),
      label: 'Giá tự đăng bán (P2P)',
      desc: 'Khoảng giá tối ưu để đăng lên Chợ Tốt / Facebook Group, bán trong 3-7 ngày.'
    },
    instantBuyPrice: {
      suggested: instantBuyPrice,
      label: 'UniMart thu mua ngay',
      desc: 'Nhận tiền mặt liền tay, shop lo kiểm định và bảo hành cho người mua sau.'
    },
    brandNewReference: brandNewAverage ? {
      averagePrice: brandNewAverage,
      source: effectiveBrandNew[0]?.source || 'websosanh',
      count: effectiveBrandNew.length,
      items: effectiveBrandNew.slice(0, 5)
    } : null,
    usedReference: usedAverage ? {
      averagePrice: usedAverage,
      source: 'chotot',
      count: effectiveUsed.length,
      items: effectiveUsed.slice(0, 5)
    } : null,
    valuationBreakdown,
    factors: factorBreakdown,
    basis: basisText,
    note: aiResult?.note || (hasMarketData
      ? 'Định giá tự động kết hợp giá máy mới và đồ cũ thực tế; phụ kiện và bảo hành đã được tính vào giá đề xuất.'
      : 'Giá đề xuất dựa trên phân tích ngoại hình và khoảng giá nền theo danh mục.'),
    marketReferences: allMarketCombined,
    priceIntegrity
  };
}

function calculateHybridMarketPrice({ brandNewProducts = [], usedMarketProducts = [], conditionResult, factorBreakdown = { multiplier: 1.0 } }) {
  const cond = Math.max(0.4, Math.min(1.0, (Number(conditionResult?.overall_condition_percent) || 80) / 100));
  const mult = factorBreakdown.multiplier || 1.0;

  const validNew = brandNewProducts.map(p => Number(p.price)).filter(p => Number.isFinite(p) && p > 0);
  const validUsed = usedMarketProducts.map(p => Number(p.price)).filter(p => Number.isFinite(p) && p > 0);

  const newAvg = validNew.length ? validNew.reduce((a, b) => a + b, 0) / validNew.length : null;
  const usedAvg = validUsed.length ? validUsed.reduce((a, b) => a + b, 0) / validUsed.length : null;

  if (usedAvg && newAvg) {
    // Trường hợp lý tưởng nhất: Có cả giá máy mới và giá Chợ Tốt đồ cũ
    // Chợ Tốt cho biết mức giá người dùng chấp nhận mua đồ cũ bình quân (~80% độ mới)
    const conditionDelta = (cond - 0.8) * 0.45;
    let estimated = usedAvg * (1 + conditionDelta) * mult;

    // Khống chế trần: Đồ cũ không thể bán đắt hơn 90% máy mới đập hộp
    estimated = Math.min(estimated, newAvg * 0.90);
    // Khống chế sàn: Không thấp hơn 45% giá Chợ Tốt trung bình
    estimated = Math.max(estimated, usedAvg * 0.45);
    return toRoundedPrice(estimated);
  }

  if (usedAvg) {
    // Chỉ có Chợ Tốt (giá đồ cũ)
    const conditionFactor = Math.max(0.65, Math.min(1.25, cond / 0.82));
    return toRoundedPrice(usedAvg * conditionFactor * mult);
  }

  if (newAvg) {
    // Chỉ có Websosanh / Shopee (giá máy mới 100%)
    const depreciation = cond * mult * 0.85; // Mất 15% phí unbox bóc seal
    return toRoundedPrice(newAvg * Math.max(0.4, Math.min(0.9, depreciation)));
  }

  return null;
}

function calculateMarketBasedPrice(marketProducts, conditionResult, factorBreakdown = { multiplier: 1.0 }) {
  const prices = marketProducts
    .map(product => Number(product.price))
    .filter(price => Number.isFinite(price) && price > 0)
    .sort((a, b) => a - b);
  if (!prices.length) return null;

  const average = prices.reduce((sum, price) => sum + price, 0) / prices.length;
  const condition = Math.max(0.6, Math.min(1, Number(conditionResult?.overall_condition_percent) / 100 || 1));
  const combinedRatio = condition * (factorBreakdown.multiplier || 1.0);
  return toRoundedPrice(average * Math.max(0.5, Math.min(1.15, combinedRatio)));
}

function calculateMultiFactors(productInfo) {
  let multiplier = 1.0;
  const details = [];

  // 1. Phụ kiện & Hộp
  const acc = productInfo.accessories || 'fullbox';
  if (acc === 'fullbox') {
    multiplier *= 1.05;
    details.push('Fullbox (+5%)');
  } else if (acc === 'none') {
    multiplier *= 0.95;
    details.push('Không phụ kiện (-5%)');
  } else {
    details.push('Phụ kiện cơ bản');
  }

  // 2. Bảo hành
  const war = productInfo.warranty || 'under_6m';
  if (war === 'over_6m') {
    multiplier *= 1.08;
    details.push('Bảo hành > 6T (+8%)');
  } else if (war === 'under_6m') {
    multiplier *= 1.04;
    details.push('Bảo hành < 6T (+4%)');
  } else {
    details.push('Hết bảo hành');
  }

  // 3. Tình trạng kỹ thuật
  const tech = productInfo.techCondition || 'stock';
  if (tech === 'modded') {
    multiplier *= 1.05;
    details.push('Đã mod âm/lube switch (+5%)');
  } else if (tech === 'minor_flaw') {
    multiplier *= 0.92;
    details.push('Lỗi kỹ thuật nhẹ (-8%)');
  }

  // 4. Cấu hình chi tiết động theo danh mục (Dynamic Specs)
  const specs = productInfo.specs || {};

  // Bàn phím cơ
  if (specs.caseType === 'aluminum') {
    multiplier *= 1.25;
    details.push('Vỏ nhôm CNC (+25%)');
  } else if (specs.caseType === 'plastic') {
    details.push('Vỏ nhựa tiêu chuẩn');
  }

  if (specs.connectionMode === '3mode') {
    multiplier *= 1.10;
    details.push('3 Mode Không Dây (+10%)');
  } else if (specs.connectionMode === '1mode') {
    details.push('Kết nối có dây');
  }

  // Điện thoại / Laptop - Tình trạng Pin
  if (specs.batteryHealth === 'poor' || specs.batteryHealth === 'under_80') {
    multiplier *= 0.90;
    details.push('Pin chai dưới 80% (-10%)');
  } else if (specs.batteryHealth === 'good' || specs.batteryHealth === 'over_90') {
    multiplier *= 1.03;
    details.push('Pin tốt > 90% (+3%)');
  }

  // Dung lượng bộ nhớ
  if (specs.storage && ['256GB', '512GB', '1TB'].includes(specs.storage)) {
    multiplier *= 1.08;
    details.push(`Bộ nhớ ${specs.storage} (+8%)`);
  } else if (specs.storage && ['<128GB', 'under_128GB', '64GB'].includes(specs.storage)) {
    multiplier *= 0.95;
    details.push('Bộ nhớ dưới 128GB (-5%)');
  }

  return {
    multiplier: Number(multiplier.toFixed(3)),
    details,
    summary: details.join(', ')
  };
}

function assessDeclaredPrice(originalPrice, base, marketProducts) {
  const declaredPrice = Number(originalPrice);
  if (!Number.isFinite(declaredPrice) || declaredPrice <= 0) {
    return { declaredPrice: null, marketDataAvailable: marketProducts.length > 0, isSuspicious: false, warning: '' };
  }

  const referencePrices = marketProducts
    .map(product => Number(product.price))
    .filter(price => Number.isFinite(price) && price > 0)
    .sort((a, b) => a - b);
  const marketAverage = referencePrices.length
    ? referencePrices.reduce((sum, price) => sum + price, 0) / referencePrices.length
    : null;
  const categoryCeiling = Number(base?.max) > 0 ? Number(base.max) : null;
  const referencePrice = marketAverage || categoryCeiling;
  const threshold = marketAverage ? marketAverage * 1.5 : null;
  const isSuspicious = Boolean(threshold && declaredPrice > threshold);

  return {
    declaredPrice,
    marketDataAvailable: referencePrices.length > 0,
    referencePrice: toRoundedPrice(referencePrice),
    deviationPercent: referencePrice ? Math.round((declaredPrice / referencePrice - 1) * 100) : null,
    isSuspicious,
    warning: isSuspicious
      ? `Giá khai báo cao hơn khoảng ${Math.round((declaredPrice / referencePrice - 1) * 100)}% so với giá tham chiếu và không được dùng để định giá.`
      : ''
  };
}

function capPriceToReference(price, referencePrice, conditionResult) {
  if (!referencePrice) return price;
  const condition = Math.max(0.2, Math.min(1, Number(conditionResult?.overall_condition_percent) / 100 || 1));
  return toRoundedPrice(Math.min(price, referencePrice * Math.max(condition, 0.6))) || price;
}

function toRoundedPrice(value) {
  const price = Number(value);
  return Number.isFinite(price) && price > 0 ? Math.round(price / 1000) * 1000 : null;
}

function createValuationBreakdown({
  anchorPrice,
  anchorLabel,
  conditionPercent = 80,
  productInfo = {},
  p2pSuggested,
  instantBuyPrice
}) {
  const base = anchorPrice || p2pSuggested;
  const items = [];

  // Mốc giá gốc
  items.push({
    key: 'anchor',
    label: anchorLabel || 'Giá tham chiếu ban đầu',
    type: 'base',
    amount: base,
    formatted: `+${Number(base).toLocaleString('vi-VN')} đ`
  });

  // Khấu hao ngoại hình theo % độ mới do YOLO phân tích
  const condPct = Math.max(20, Math.min(100, Number(conditionPercent) || 80));
  const condDiffRatio = (condPct - 100) / 100;
  const condAmount = Math.round((base * condDiffRatio) / 1000) * 1000;
  items.push({
    key: 'condition',
    label: `Khấu hao ngoại hình (AI chấm: ${condPct}%)`,
    type: condAmount < 0 ? 'minus' : 'neutral',
    amount: condAmount,
    formatted: condAmount === 0 ? '0 đ' : `${Number(condAmount).toLocaleString('vi-VN')} đ`
  });

  // Phụ kiện & Hộp
  const acc = productInfo.accessories || 'fullbox';
  let accAmount = 0;
  let accLabel = 'Phụ kiện cơ bản';
  if (acc === 'fullbox') {
    accAmount = Math.round((base * 0.05) / 1000) * 1000;
    accLabel = 'Đầy đủ hộp & phụ kiện zin (+5%)';
  } else if (acc === 'none') {
    accAmount = Math.round((base * -0.05) / 1000) * 1000;
    accLabel = 'Không kèm phụ kiện (-5%)';
  }
  items.push({
    key: 'accessories',
    label: accLabel,
    type: accAmount > 0 ? 'plus' : (accAmount < 0 ? 'minus' : 'neutral'),
    amount: accAmount,
    formatted: accAmount > 0 ? `+${Number(accAmount).toLocaleString('vi-VN')} đ` : (accAmount < 0 ? `${Number(accAmount).toLocaleString('vi-VN')} đ` : '0 đ')
  });

  // Bảo hành
  const war = productInfo.warranty || 'under_6m';
  let warAmount = 0;
  let warLabel = 'Hết hạn bảo hành';
  if (war === 'over_6m') {
    warAmount = Math.round((base * 0.08) / 1000) * 1000;
    warLabel = 'Còn bảo hành chính hãng > 6T (+8%)';
  } else if (war === 'under_6m') {
    warAmount = Math.round((base * 0.04) / 1000) * 1000;
    warLabel = 'Còn bảo hành chính hãng < 6T (+4%)';
  }
  items.push({
    key: 'warranty',
    label: warLabel,
    type: warAmount > 0 ? 'plus' : 'neutral',
    amount: warAmount,
    formatted: warAmount > 0 ? `+${Number(warAmount).toLocaleString('vi-VN')} đ` : '0 đ'
  });

  // Tình trạng kỹ thuật
  const tech = productInfo.techCondition || 'stock';
  let techAmount = 0;
  let techLabel = 'Nội thất & chức năng nguyên bản';
  if (tech === 'modded') {
    techAmount = Math.round((base * 0.05) / 1000) * 1000;
    techLabel = 'Đã nâng cấp / tinh chỉnh (+5%)';
  } else if (tech === 'minor_flaw') {
    techAmount = Math.round((base * -0.08) / 1000) * 1000;
    techLabel = 'Có lỗi chức năng nhỏ (-8%)';
  }
  if (tech !== 'stock') {
    items.push({
      key: 'tech',
      label: techLabel,
      type: techAmount > 0 ? 'plus' : 'minus',
      amount: techAmount,
      formatted: techAmount > 0 ? `+${Number(techAmount).toLocaleString('vi-VN')} đ` : `${Number(techAmount).toLocaleString('vi-VN')} đ`
    });
  }

  return {
    anchorPrice: base,
    anchorLabel,
    items,
    p2pFinal: p2pSuggested,
    instantBuyFinal: instantBuyPrice,
    instantBuyDiscount: Math.round(p2pSuggested - instantBuyPrice)
  };
}

module.exports = {
  suggestPrice,
  assessDeclaredPrice,
  capPriceToReference,
  calculateMarketBasedPrice,
  calculateHybridMarketPrice,
  calculateMultiFactors,
  createValuationBreakdown
};
