// test/buyRequestAndVerify.test.js — Kiểm thử tính năng Buy Requests, Verification, Specs & Session
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  saveAssessment,
  getAssessmentByCertId,
  createBuyRequest,
  getBuyRequests
} = require('../db/priceDatabase');
const { calculateMultiFactors } = require('../services/priceService');

test('Assessment storage: lưu và truy vấn hồ sơ kiểm định theo cert_id', async () => {
  const testCertId = 'UM-TEST-' + Date.now();
  const assessmentData = {
    certId: testCertId,
    productName: 'Bàn phím cơ LEOBOG HI75C PRO',
    category: 'Bàn phím cơ',
    conditionPercent: 96,
    conditionLabel: 'Rất tốt',
    defectCount: 1,
    suggestedPrice: 1350000,
    p2pPrice: 1300000,
    instantBuyPrice: 1040000,
    defectsJson: JSON.stringify([{ angle: 'front', label: 'Vết xước nhỏ', confidence: 0.85 }]),
    rawResultJson: JSON.stringify({ ok: true }),
    createdAt: new Date().toISOString()
  };

  await saveAssessment(assessmentData);
  const found = await getAssessmentByCertId(testCertId);

  assert.ok(found, 'Phải tìm thấy hồ sơ kiểm định vừa lưu');
  assert.equal(found.cert_id, testCertId);
  assert.equal(found.product_name, 'Bàn phím cơ LEOBOG HI75C PRO');
  assert.equal(found.condition_percent, 96);
  assert.equal(found.defect_count, 1);
});

test('Buy requests: tạo yêu cầu thu mua và lưu vào database', async () => {
  const testPhone = '0988' + Math.floor(100000 + Math.random() * 900000);
  const reqData = {
    certId: 'UM-TEST-BUY',
    customerName: 'Nguyễn Văn Test',
    phone: testPhone,
    address: '123 Đường Số 1, TP. Thủ Đức',
    productName: 'Bàn phím cơ LEOBOG HI75C PRO',
    instantBuyPrice: 1050000,
    note: 'Cần bán gấp trong ngày'
  };

  const created = await createBuyRequest(reqData);
  assert.ok(created.id, 'Phải sinh ID cho yêu cầu thu mua');

  const list = await getBuyRequests(10);
  const matched = list.find(r => r.phone === testPhone);
  assert.ok(matched, 'Yêu cầu thu mua phải nằm trong danh sách');
  assert.equal(matched.customer_name, 'Nguyễn Văn Test');
  assert.equal(matched.instant_buy_price, 1050000);
  assert.equal(matched.status, 'pending');
});

test('calculateMultiFactors: điều chỉnh hệ số giá theo thông số động (Dynamic Specs)', () => {
  // Case 1: Bàn phím vỏ nhôm CNC + 3 mode vs Vỏ nhựa
  const keyboardAluminum = calculateMultiFactors({
    category: 'Bàn phím cơ',
    specs: { caseType: 'aluminum', connectionMode: '3mode' }
  });
  const keyboardPlastic = calculateMultiFactors({
    category: 'Bàn phím cơ',
    specs: { caseType: 'plastic', connectionMode: '1mode' }
  });

  assert.ok(
    keyboardAluminum.multiplier > keyboardPlastic.multiplier,
    'Bàn phím vỏ nhôm 3 mode phải có hệ số giá cao hơn vỏ nhựa 1 mode'
  );
  assert.ok(keyboardAluminum.summary.includes('Vỏ nhôm CNC'));
  assert.ok(keyboardAluminum.summary.includes('3 Mode Không Dây'));

  // Case 2: Điện thoại pin chai vs pin tốt
  const phoneGoodBattery = calculateMultiFactors({
    category: 'Điện thoại',
    specs: { batteryHealth: 'good', storage: '256GB' }
  });
  const phoneDegradedBattery = calculateMultiFactors({
    category: 'Điện thoại',
    specs: { batteryHealth: 'poor', storage: '64GB' }
  });

  assert.ok(
    phoneGoodBattery.multiplier > phoneDegradedBattery.multiplier,
    'Điện thoại pin tốt + dung lượng cao phải có hệ số cao hơn pin chai'
  );
  assert.ok(phoneDegradedBattery.summary.includes('Pin chai dưới 80%'));
  assert.ok(phoneGoodBattery.summary.includes('Bộ nhớ 256GB'));
});

test('resolveMobileUrl: sinh URL camera đồng bộ chính xác cho cả LAN và Cloudflare Tunnel', () => {
  const sessionRoute = require('../routes/session');
  const resolveMobileUrl = sessionRoute.resolveMobileUrl;

  // 1. Trường hợp truy cập từ Localhost -> trỏ về IP LAN + Port 4000
  const reqLocal = {
    protocol: 'http',
    headers: { host: 'localhost:4000' }
  };
  const urlLocal = resolveMobileUrl(reqLocal, 'SYNC-123', '192.168.1.50');
  assert.equal(urlLocal, 'http://192.168.1.50:4000/mobile-capture.html?session=SYNC-123');

  // 2. Trường hợp truy cập qua Cloudflare Tunnel HTTPS (không có port, có x-forwarded-proto và domain)
  const reqTunnel = {
    protocol: 'http',
    headers: {
      host: 'localhost:4000',
      'x-forwarded-host': 'unimart-cv-demo.trycloudflare.com',
      'x-forwarded-proto': 'https'
    }
  };
  const urlTunnel = resolveMobileUrl(reqTunnel, 'SYNC-ABC', '192.168.1.50');
  assert.equal(urlTunnel, 'https://unimart-cv-demo.trycloudflare.com/mobile-capture.html?session=SYNC-ABC');

  // 3. Trường hợp frontend chủ động gửi host tùy chỉnh
  const reqCustom = {
    protocol: 'http',
    body: { host: '192.168.1.99:4000' }
  };
  const urlCustom = resolveMobileUrl(reqCustom, 'SYNC-999', '192.168.1.50');
  assert.equal(urlCustom, 'http://192.168.1.99:4000/mobile-capture.html?session=SYNC-999');
});
