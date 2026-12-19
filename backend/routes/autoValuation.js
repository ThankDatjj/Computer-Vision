// routes/autoValuation.js — Endpoint thẩm định & định giá thanh lý tự động khi người dùng chưa rõ tên/giá
const express = require('express');
const multer = require('multer');
const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 } // 8MB / ảnh
});

const { identifyProductFromImages, calculateLiquidationPrices } = require('../services/autoIdentifyService');
const { findBrandNewProducts } = require('../services/webSoSanhService');
const { findChoTotProducts } = require('../services/choTotService');
const { analyzeCondition } = require('../services/yoloService');

const ACCEPTED_IMAGE_FIELDS = [
  { name: 'front', maxCount: 1 },
  { name: 'back', maxCount: 1 },
  { name: 'label', maxCount: 1 },
  { name: 'image', maxCount: 1 }
];

/**
 * 1. BƯỚC NHẬN DIỆN: Đọc ảnh và nhận diện tên thiết bị, mã model, danh mục
 * POST /api/auto-valuation/identify
 */
router.post('/identify', upload.fields(ACCEPTED_IMAGE_FIELDS), async (req, res) => {
  try {
    const files = req.files || {};
    const images = [];

    // Gom tất cả các góc ảnh được gửi lên
    for (const field of ['front', 'back', 'label', 'image']) {
      if (files[field] && files[field][0]) {
        images.push({
          angle: field,
          buffer: files[field][0].buffer,
          mimeType: files[field][0].mimetype
        });
      }
    }

    if (images.length === 0) {
      return res.status(400).json({ error: 'Vui lòng cung cấp ít nhất 1 ảnh sản phẩm để nhận diện.' });
    }

    const identification = await identifyProductFromImages(images);
    return res.json({
      success: true,
      identification
    });
  } catch (err) {
    console.error('[autoValuation/identify] Lỗi nhận diện:', err);
    return res.status(500).json({
      error: 'Không thể nhận diện sản phẩm tự động: ' + err.message
    });
  }
});

/**
 * 2. BƯỚC ĐỊNH GIÁ THANH LÝ TOÀN DIỆN
 * POST /api/auto-valuation/estimate
 */
router.post('/estimate', upload.fields(ACCEPTED_IMAGE_FIELDS), async (req, res) => {
  try {
    const { name, category, manualCondition } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Tên sản phẩm không được để trống.' });
    }

    const effectiveCategory = category || 'Thiết bị điện tử khác';
    const files = req.files || {};
    const images = [];

    for (const field of ['front', 'back', 'label', 'image']) {
      if (files[field] && files[field][0]) {
        images.push({
          angle: field,
          buffer: files[field][0].buffer,
          mimeType: files[field][0].mimetype,
          width: Number(req.body[`${field}_width`]) || 1280,
          height: Number(req.body[`${field}_height`]) || 960
        });
      }
    }

    // 1. Phân tích tình trạng ngoại quan bằng YOLO (nếu có đủ ảnh) hoặc theo điểm mặc định
    let conditionResult = {
      overall_condition_percent: manualCondition ? Number(manualCondition) : 88,
      total_scratches: 0,
      side_conditions: []
    };

    if (images.length >= 1) {
      try {
        const yoloResult = await analyzeCondition(images);
        if (yoloResult && Number.isFinite(Number(yoloResult.overall_condition_percent))) {
          conditionResult = yoloResult;
        }
      } catch (yoloErr) {
        console.warn('[autoValuation/estimate] YOLOv8 không khả dụng, dùng ước lượng độ mới:', yoloErr.message);
      }
    }

    const conditionPercent = Math.round(Number(conditionResult.overall_condition_percent) || 85);

    // 2. Tra cứu thị trường đa nguồn song song (Websosanh máy mới & Chợ Tốt đồ cũ)
    const [brandNewProducts, usedMarketProducts] = await Promise.all([
      findBrandNewProducts(name).catch(err => {
        console.warn('[autoValuation] Lỗi tra cứu giá mới:', err.message);
        return [];
      }),
      findChoTotProducts(name).catch(err => {
        console.warn('[autoValuation] Lỗi tra cứu Chợ Tốt:', err.message);
        return [];
      })
    ]);

    // 3. Tính toán 3 mức giá thanh lý tối ưu
    const valuation = calculateLiquidationPrices({
      name,
      category: effectiveCategory,
      conditionPercent,
      brandNewProducts,
      usedMarketProducts
    });

    return res.json({
      success: true,
      product: {
        name,
        category: effectiveCategory
      },
      conditionResult: {
        ...conditionResult,
        overall_condition_percent: conditionPercent
      },
      valuation,
      marketReferences: {
        brandNew: brandNewProducts.slice(0, 5),
        used: usedMarketProducts.slice(0, 5)
      }
    });
  } catch (err) {
    console.error('[autoValuation/estimate] Lỗi định giá:', err);
    return res.status(500).json({
      error: 'Không thể định giá sản phẩm: ' + err.message
    });
  }
});

module.exports = router;
