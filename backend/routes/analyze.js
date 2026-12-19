// routes/analyze.js — nhận ảnh (tối thiểu 2 góc chính: front, back) + thông tin sản phẩm, điều phối sang 2 nhánh:
// [AI Nhận Diện Tình Trạng]  và  [Cơ Sở Dữ Liệu Giá], rồi gộp kết quả trả về.

const express = require('express');
const multer = require('multer');
const router = express.Router();

const ALL_ANGLES = ['front', 'back', 'left', 'right', 'top', 'bottom'];
const REQUIRED_ANGLES = ['front', 'back'];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 35 * 1024 * 1024 } // 35MB / ảnh
});

const uploadFields = upload.fields(ALL_ANGLES.map(a => ({ name: a, maxCount: 1 })));

const { analyzeCondition } = require('../services/yoloService');
const { suggestPrice } = require('../services/priceService');
const { findBrandNewProducts } = require('../services/webSoSanhService');
const { findChoTotProducts } = require('../services/choTotService');
const { findShopeeProducts } = require('../services/shopeeService');
const { saveAssessment } = require('../db/priceDatabase');

router.post(
  '/',
  (req, res, next) => {
    uploadFields(req, res, (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: 'Dung lượng ảnh quá lớn (tối đa 35MB mỗi ảnh). Vui lòng chọn ảnh dung lượng nhỏ hơn.' });
        }
        return res.status(400).json({ error: `Lỗi tải ảnh lên: ${err.message}` });
      }
      next();
    });
  },
  async (req, res) => {
    try {
      const files = req.files || {};

      // Kiểm tra tối thiểu 2 góc ảnh bắt buộc
      for (const a of REQUIRED_ANGLES) {
        if (!files[a]) {
          return res.status(400).json({ error: `Thiếu góc ảnh bắt buộc: ${a === 'front' ? 'Mặt trước (front)' : 'Mặt sau (back)'}` });
        }
      }

      // Lấy tất cả các góc ảnh được người dùng cung cấp
      const providedAngles = ALL_ANGLES.filter(a => Boolean(files[a]));

      const images = providedAngles.map(a => ({
        angle: a,
        buffer: files[a][0].buffer,
        mimeType: files[a][0].mimetype,
        width: Number(req.body[`${a}_width`]),
        height: Number(req.body[`${a}_height`])
      }));

      let specs = {};
      try {
        specs = typeof req.body.specs === 'string' ? JSON.parse(req.body.specs) : (req.body.specs || {});
      } catch {
        specs = {};
      }

      const productInfo = {
        name: req.body.name,
        category: req.body.category,
        originalPrice: req.body.originalPrice ? Number(req.body.originalPrice) : null,
        monthsUsed: req.body.monthsUsed ? Number(req.body.monthsUsed) : null,
        accessories: req.body.accessories || 'fullbox',
        warranty: req.body.warranty || 'under_6m',
        techCondition: req.body.techCondition || 'stock',
        specs,
        note: req.body.note || ''
      };

      if (!productInfo.name || !productInfo.category) {
        return res.status(400).json({ error: 'Thiếu tên sản phẩm hoặc danh mục.' });
      }

      // Nhánh 1: YOLOv8 phân loại tình trạng từ các góc ảnh được cung cấp.
      const conditionResult = await analyzeCondition(images, productInfo);

      // Nhánh 2: Khảo sát thị trường đa nguồn song song:
      // - Chợ Tốt (giá máy cũ 2nd hand thực tế)
      // - Websosanh / Tiki (mốc giá máy mới 100% thị trường)
      let brandNewProducts = [];
      let usedMarketProducts = [];
      let marketLookupError = null;

      try {
        const [wssResult, ctResult] = await Promise.allSettled([
          findBrandNewProducts(productInfo.name),
          findChoTotProducts(productInfo.name)
        ]);

        if (wssResult.status === 'fulfilled' && Array.isArray(wssResult.value)) {
          brandNewProducts = wssResult.value;
        }
        if (ctResult.status === 'fulfilled' && Array.isArray(ctResult.value)) {
          usedMarketProducts = ctResult.value;
        }

        // Nếu cả 2 nguồn mới đều chưa có, thử fallback qua Shopee
        if (!brandNewProducts.length && !usedMarketProducts.length) {
          try {
            const shopeeResult = await findShopeeProducts(productInfo.name);
            brandNewProducts = shopeeResult;
          } catch (shopeeErr) {
            console.warn('[analyze] Shopee fallback error:', shopeeErr.message);
          }
        }
      } catch (err) {
        marketLookupError = err.message;
        console.warn('[analyze] Lỗi tra cứu thị trường:', err.message);
      }

      // Nhánh 3: Cơ Sở Dữ Liệu Giá kết hợp tính toán định giá
      const priceResult = await suggestPrice({
        category: productInfo.category,
        originalPrice: productInfo.originalPrice,
        conditionResult,
        productInfo,
        brandNewProducts,
        usedMarketProducts,
        marketProducts: [...brandNewProducts, ...usedMarketProducts],
        marketLookupError
      });

      // Sinh mã kiểm định chuẩn xác thực và lưu vào cơ sở dữ liệu
      const certId = 'UM-' + Date.now().toString(36).toUpperCase() + '-' + Math.floor(Math.random() * 899 + 100);
      try {
        await saveAssessment({
          certId,
          productName: productInfo.name,
          category: productInfo.category,
          conditionPercent: conditionResult.overall_condition_percent,
          conditionLabel: conditionResult.condition_label,
          defectCount: conditionResult.defect_count,
          suggestedPrice: priceResult.suggestedPrice,
          p2pPrice: priceResult.p2pPrice?.suggested || priceResult.suggestedPrice,
          instantBuyPrice: priceResult.instantBuyPrice?.suggested || Math.round((priceResult.p2pPrice?.suggested || priceResult.suggestedPrice) * 0.8),
          defectsJson: JSON.stringify(conditionResult.defects || []),
          rawResultJson: JSON.stringify({ product: productInfo, condition: conditionResult, price: priceResult }),
          createdAt: new Date().toISOString()
        });
      } catch (dbErr) {
        console.warn('[analyze] Lỗi lưu assessment vào DB:', dbErr.message);
      }

      // Gộp kết quả (điểm hội tụ của sơ đồ)
      res.json({
        certId,
        product: productInfo,
        condition: conditionResult,
        price: priceResult
      });
    } catch (err) {
      console.error('[analyze] error:', err);
      res.status(err.statusCode || 500).json({ error: err.message || 'Lỗi xử lý phân tích.' });
    }
  }
);

module.exports = router;
