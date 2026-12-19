const assert = require('node:assert/strict');
const test = require('node:test');

process.env.YOLO_PREDICT_URL = 'http://localhost:8000/predict';
const { analyzeCondition } = require('../services/yoloService');

const ANGLES = ['front', 'back', 'left', 'right', 'top', 'bottom'];

test('counts each prediction as a scratch and scores all six views', async () => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return Response.json({
      status: 'success',
      predictions: calls.length === 3
        ? [{ class_id: 0, class_name: '0', confidence: 0.57, bbox: [896, 718, 1280, 959] }]
        : []
    });
  };

  try {
    const result = await analyzeCondition(ANGLES.map(angle => ({
      angle,
      buffer: Buffer.from(angle),
      mimeType: 'image/jpeg',
      width: 1280,
      height: 960
    })));

    assert.equal(calls.length, 6);
    assert.equal(calls[0].url, 'http://localhost:8000/predict');
    assert.equal(calls[0].options.method, 'POST');
    assert.deepEqual([...calls[0].options.body.keys()], ['file']);
    assert.equal(calls[0].options.body.get('file').name, 'front.jpg');
    assert.equal(result.defect_count, 1);
    assert.equal(result.defects[0].class, 'scratch_small');
    assert.equal(result.defects[0].label, 'Vết xước');
    assert.equal(result.defects[0].source_class_id, 0);
    assert.equal(result.detections_by_angle.left.count, 1);
    assert.equal(result.side_notes.left, 'Phát hiện 1 vết xước.');
    assert.equal(result.overall_condition_percent, 69);
  } finally {
    global.fetch = originalFetch;
  }
});

test('rejects single-image responses without a predictions or defects array', async () => {
  const originalFetch = global.fetch;
  const originalDebug = process.env.YOLO_DEBUG;
  process.env.YOLO_DEBUG = 'true';
  global.fetch = async () => Response.json({ prediction: 'good' });

  try {
    await assert.rejects(
      analyzeCondition([{
        angle: 'front', buffer: Buffer.from('image'), mimeType: 'image/jpeg', width: 1280, height: 960
      }]),
      { message: /mảng defects hoặc predictions.*Phản hồi API: \{"prediction":"good"\}/, statusCode: 502 }
    );
  } finally {
    global.fetch = originalFetch;
    if (originalDebug === undefined) delete process.env.YOLO_DEBUG;
    else process.env.YOLO_DEBUG = originalDebug;
  }
});

test('supports defects array and filters background defects with overlap_with_product < 70', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => Response.json({
    status: 'success',
    is_product_detected: true,
    product_info: { bbox: [190, 211, 1263, 955] },
    defects: [
      { class_id: 0, class_name: '0', confidence: 0.83, bbox: [236, 307, 1040, 526], overlap_with_product: 100 },
      { class_id: 0, class_name: '0', confidence: 0.78, bbox: [739, 641, 859, 686], overlap_with_product: 57.8 },
      { class_id: 0, class_name: '0', confidence: 0.25, bbox: [200, 300, 300, 400], overlap_with_product: 95 }
    ],
    visualizations: { result_image: 'data:image/jpeg;base64,mock' }
  });

  try {
    const result = await analyzeCondition(ANGLES.map(angle => ({
      angle,
      buffer: Buffer.from(angle),
      mimeType: 'image/jpeg',
      width: 1280,
      height: 960
    })));

    assert.equal(result.detections_by_angle.front.count, 1);
    assert.equal(result.visualizations_by_angle.front, 'data:image/jpeg;base64,mock');
    assert.equal(result.defects[0].overlap_with_product, 100);
  } finally {
    global.fetch = originalFetch;
  }
});

test('preserves hairline scratches and applies phone threshold for Điện thoại category', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => Response.json({
    status: 'success',
    is_product_detected: true,
    product_info: { bbox: [100, 100, 1100, 900] },
    defects: [
      // Vết xước tóc mảnh trên kính màn hình điện thoại: rộng 2px, dài 60px, confidence 0.30
      { class_id: 0, class_name: 'scratch_small', confidence: 0.30, bbox: [500, 300, 502, 360], overlap_with_product: 98 }
    ]
  });

  try {
    const result = await analyzeCondition(
      ANGLES.map(angle => ({
        angle,
        buffer: Buffer.from(angle),
        mimeType: 'image/jpeg',
        width: 1280,
        height: 960
      })),
      { category: 'Điện thoại' }
    );

    assert.equal(result.defect_count, 6); // 1 defect trên mỗi góc
    assert.equal(result.detections_by_angle.front.count, 1);
    assert.equal(result.defects[0].class, 'scratch_small');
  } finally {
    global.fetch = originalFetch;
  }
});

test('getCategoryProfile maps categories to profiles correctly', () => {
  const { getCategoryProfile } = require('../services/yoloService');

  const kbProf = getCategoryProfile({ category: 'Bàn phím cơ', name: 'LEOBOG Hi75' });
  assert.equal(kbProf.profileName, 'keyboard');
  assert.equal(kbProf.effectiveConf, 0.65);
  assert.equal(kbProf.maxBoxAreaRatio, 0.035);
  assert.equal(kbProf.minOverlap, 70);

  const phoneProf = getCategoryProfile({ category: 'Điện thoại', name: 'iPhone 13' });
  assert.equal(phoneProf.profileName, 'smartphone');
  assert.equal(phoneProf.effectiveConf, 0.22);
  assert.equal(phoneProf.maxBoxAreaRatio, 0.35);
  assert.equal(phoneProf.minOverlap, 35);

  const laptopProf = getCategoryProfile({ category: 'Laptop', name: 'MacBook Air' });
  assert.equal(laptopProf.profileName, 'laptop');
  assert.equal(laptopProf.maxBoxAreaRatio, 0.15);
});

test('filters out keycap cluster false positives and weak detections for Bàn phím cơ', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => Response.json({
    status: 'success',
    is_product_detected: true,
    product_info: { bbox: [100, 100, 1100, 900] },
    defects: [
      // 1. Cụm phím chữ khổng lồ (area 18%, conf 0.46) -> Phải bị loại bởi maxBoxAreaRatio (3.5%) và conf (0.65)
      { class_id: 0, class_name: 'scratch_large', confidence: 0.46, bbox: [200, 200, 900, 700], overlap_with_product: 98 },
      // 2. Vết trên lót chuột (overlap 40% < 70%, conf 0.60 < 0.65) -> Phải bị loại
      { class_id: 0, class_name: 'scratch_small', confidence: 0.60, bbox: [20, 20, 60, 60], overlap_with_product: 40 },
      // 3. Vết xước nhỏ thật trên vỏ case nhôm (area 0.2%, overlap 95%, conf 0.72 >= 0.65) -> Phải được giữ lại
      { class_id: 0, class_name: 'scratch_small', confidence: 0.72, bbox: [300, 300, 340, 320], overlap_with_product: 95 }
    ]
  });

  try {
    const result = await analyzeCondition(
      ANGLES.map(angle => ({
        angle,
        buffer: Buffer.from(angle),
        mimeType: 'image/jpeg',
        width: 1280,
        height: 960
      })),
      { category: 'Bàn phím cơ', name: 'LEOBOG Hi75' }
    );

    // Chỉ có defect số 3 là hợp lệ, mỗi góc 1 defect
    assert.equal(result.defect_count, 6);
    assert.equal(result.detections_by_angle.front.count, 1);
    assert.equal(result.defects[0].confidence, 0.72);
  } finally {
    global.fetch = originalFetch;
  }
});