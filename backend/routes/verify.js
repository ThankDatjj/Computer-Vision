// routes/verify.js — Xác thực chứng nhận kiểm định AI UniMart
const express = require('express');
const router = express.Router();
const path = require('path');
const QRCode = require('qrcode');
const { getAssessmentByCertId } = require('../db/priceDatabase');

// API sinh mã QR
router.get('/qr', async (req, res) => {
  try {
    const text = req.query.text || '';
    if (!text) {
      return res.status(400).json({ error: 'Thiếu tham số text' });
    }
    const width = Math.min(600, Math.max(100, Number(req.query.width) || 200));
    const dataUrl = await QRCode.toDataURL(text, {
      margin: 1,
      width,
      color: {
        dark: '#051b22',
        light: '#ffffff'
      }
    });
    res.json({ dataUrl });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi sinh mã QR: ' + err.message });
  }
});

// API tra cứu thông tin thẩm định theo certId
router.get('/api/verify/:certId', async (req, res) => {
  try {
    const { certId } = req.params;
    const assessment = await getAssessmentByCertId(certId);
    if (!assessment) {
      return res.status(404).json({ error: 'Không tìm thấy chứng nhận kiểm định với mã ' + certId });
    }

    let defects = [];
    try {
      defects = JSON.parse(assessment.defects_json || '[]');
    } catch {
      defects = [];
    }

    res.json({
      success: true,
      assessment: {
        certId: assessment.cert_id,
        productName: assessment.product_name,
        category: assessment.category,
        conditionPercent: assessment.condition_percent,
        conditionLabel: assessment.condition_label,
        defectCount: assessment.defect_count,
        suggestedPrice: assessment.suggested_price,
        p2pPrice: assessment.p2p_price,
        instantBuyPrice: assessment.instant_buy_price,
        defects,
        createdAt: assessment.created_at
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Trang xác thực công khai
router.get('/verify/:certId', (req, res) => {
  const frontendPath = path.join(__dirname, '..', '..', 'frontend');
  res.sendFile(path.join(frontendPath, 'verify.html'));
});

module.exports = router;
