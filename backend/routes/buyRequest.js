// routes/buyRequest.js — Tiếp nhận yêu cầu thu mua & gửi thông báo Telegram
const express = require('express');
const router = express.Router();
const { createBuyRequest, getBuyRequests } = require('../db/priceDatabase');
const { sendBuyRequestAlert } = require('../services/telegramService');

router.post('/', async (req, res) => {
  try {
    const { certId, customerName, phone, address, productName, instantBuyPrice, note } = req.body;

    if (!customerName || !phone || !address || instantBuyPrice === undefined || instantBuyPrice === null) {
      return res.status(400).json({ error: 'Vui lòng cung cấp đầy đủ họ tên, số điện thoại, địa chỉ và giá thu mua.' });
    }

    const buyRequest = {
      certId: certId || null,
      customerName: String(customerName).trim(),
      phone: String(phone).trim(),
      address: String(address).trim(),
      productName: productName ? String(productName).trim() : 'Sản phẩm đã thẩm định',
      instantBuyPrice: Number(instantBuyPrice),
      note: note ? String(note).trim() : null,
      status: 'pending',
      createdAt: new Date().toISOString()
    };

    const saved = await createBuyRequest(buyRequest);

    // Bắn thông báo Telegram bất đồng bộ cho Admin
    sendBuyRequestAlert(buyRequest).catch(err => {
      console.warn('[buyRequest] Lỗi background alert:', err.message);
    });

    res.json({
      success: true,
      id: saved.id,
      message: 'Đã tiếp nhận yêu cầu thu mua thành công! Nhân viên UniMart sẽ liên hệ bạn trong 15 phút.'
    });
  } catch (err) {
    console.error('[buyRequest] Lỗi tạo yêu cầu:', err);
    res.status(500).json({ error: 'Không thể lưu yêu cầu thu mua: ' + err.message });
  }
});

router.get('/', async (req, res) => {
  try {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const requests = await getBuyRequests(limit);
    res.json({ success: true, count: requests.length, requests });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
