const express = require('express');
const { findShopeeProducts } = require('../services/shopeeService');

const router = express.Router();

router.get('/', async (req, res) => {
  const query = String(req.query.name || '').trim();
  if (query.length < 2) return res.status(400).json({ error: 'Tên sản phẩm phải có ít nhất 2 ký tự.' });

  try {
    const products = await findShopeeProducts(query);
    res.json({ source: 'shopee', query, products });
  } catch (err) {
    console.error('[market-prices] error:', err);
    res.status(502).json({ error: err.message || 'Không lấy được dữ liệu giá tham chiếu.' });
  }
});

module.exports = router;