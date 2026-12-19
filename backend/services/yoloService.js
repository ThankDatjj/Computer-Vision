const YOLO_SERVICE_URL = process.env.YOLO_SERVICE_URL || 'http://127.0.0.1:8001/analyze';
const YOLO_PREDICT_URL = process.env.YOLO_PREDICT_URL;
const REQUEST_TIMEOUT_MS = Number(process.env.YOLO_REQUEST_TIMEOUT_MS) || 120000;
const CONFIDENCE_THRESHOLD = Number(process.env.YOLO_CONFIDENCE_THRESHOLD) || 0.45;
const FILTER_BORDER_MARGIN = process.env.YOLO_FILTER_BORDER_MARGIN !== 'false';
const MIN_OVERLAP_PERCENT = Number(process.env.YOLO_MIN_OVERLAP_PERCENT) || 70;
const YOLO_CONCURRENCY = Math.max(1, Number(process.env.YOLO_CONCURRENCY) || 2);

/** Điều phối thực thi mảng tác vụ bất đồng bộ với giới hạn số luồng đồng thời (concurrency control) */
async function asyncMapLimit(items, limit, asyncFn) {
  const results = new Array(items.length);
  let currentIndex = 0;

  async function worker() {
    while (currentIndex < items.length) {
      const idx = currentIndex++;
      results[idx] = await asyncFn(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

function isBorderArtifact(bbox, imageWidth, imageHeight, marginRatio = 0.035) {
  const [x1, y1, x2, y2] = bbox;
  const boxW = Math.max(0, x2 - x1);
  const boxH = Math.max(0, y2 - y1);
  const marginX = imageWidth * marginRatio;
  const marginY = imageHeight * marginRatio;

  if (x1 <= marginX && x2 <= marginX * 2.5 && boxW < imageWidth * 0.12) return true;
  if (y1 <= marginY && y2 <= marginY * 2.5 && boxH < imageHeight * 0.12) return true;
  if (x2 >= (imageWidth - marginX) && x1 >= (imageWidth - marginX * 2.5) && boxW < imageWidth * 0.12) return true;
  if (y2 >= (imageHeight - marginY) && y1 >= (imageHeight - marginY * 2.5) && boxH < imageHeight * 0.12) return true;

  return false;
}

function getCategoryProfile(productInfo = {}) {
  const categoryStr = (productInfo?.category || '').toLowerCase();
  const nameStr = (productInfo?.name || productInfo?.productName || '').toLowerCase();
  const raw = `${categoryStr} ${nameStr}`.trim();

  // 1. Điện thoại / Máy tính bảng (mặt kính nhạy, bắt vết nứt tóc mờ)
  if (['thoại', 'phone', 'smartphone', 'di động', 'mobile', 'iphone', 'samsung', 'oppo', 'xiaomi', 'redmi', 'vivo', 'realme', 'ipad', 'tablet', 'máy tính bảng'].some(kw => raw.includes(kw))) {
    return {
      profileName: 'smartphone',
      effectiveConf: Number(process.env.YOLO_PHONE_CONFIDENCE_THRESHOLD) || 0.22,
      minOverlap: 35,
      maxAspect: 45,
      maxBoxAreaRatio: 0.35
    };
  }

  // 2. Bàn phím cơ / Gaming Gear (khắt khe, loại trừ khe rãnh phím và lót chuột)
  if (['bàn phím', 'keyboard', 'keycap', 'phím cơ', 'leobog', 'aula', 'keychron', 'akko', 'rk', 'filco', 'corsair k'].some(kw => raw.includes(kw))) {
    return {
      profileName: 'keyboard',
      effectiveConf: Number(process.env.YOLO_KEYBOARD_CONFIDENCE_THRESHOLD) || 0.65,
      minOverlap: 70,
      maxAspect: 12,
      maxBoxAreaRatio: 0.035
    };
  }

  // 3. Laptop / Máy tính xách tay
  if (['laptop', 'macbook', 'máy tính xách tay', 'notebook', 'thinkpad', 'dell xps'].some(kw => raw.includes(kw))) {
    return {
      profileName: 'laptop',
      effectiveConf: Number(process.env.YOLO_LAPTOP_CONFIDENCE_THRESHOLD) || 0.42,
      minOverlap: 60,
      maxAspect: 25,
      maxBoxAreaRatio: 0.15
    };
  }

  // 4. Mặc định
  return {
    profileName: 'general',
    effectiveConf: CONFIDENCE_THRESHOLD,
    minOverlap: MIN_OVERLAP_PERCENT,
    maxAspect: 25,
    maxBoxAreaRatio: 0.60
  };
}

async function analyzeCondition(images, productInfo = {}) {
  if (YOLO_PREDICT_URL) {
    try {
      return await analyzeWithSingleImageApi(images, productInfo);
    } catch (apiErr) {
      if (apiErr.statusCode === 503 || String(apiErr.message).includes('Không kết nối được')) {
        console.warn(`[YOLO] Không thể kết nối API ngoài tại ${YOLO_PREDICT_URL} (${apiErr.message}). Tự động fallback sang dịch vụ YOLOv8 tích hợp tại ${YOLO_SERVICE_URL}...`);
        return await analyzeWithBuiltinService(images, productInfo);
      }
      throw apiErr;
    }
  }

  return analyzeWithBuiltinService(images, productInfo);
}

async function analyzeWithBuiltinService(images, productInfo = {}) {
  const form = new FormData();
  for (const image of images) {
    const blob = new Blob([image.buffer], { type: image.mimeType || 'application/octet-stream' });
    form.append(image.angle, blob, `${image.angle}.jpg`);
  }
  if (productInfo?.category) {
    form.append('category', productInfo.category);
  }
  if (productInfo?.name) {
    form.append('product_name', productInfo.name);
  }

  let response;
  try {
    response = await fetch(YOLO_SERVICE_URL, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch (err) {
    const error = new Error(`Không kết nối được dịch vụ YOLOv8 tại ${YOLO_SERVICE_URL}: ${err.message}`);
    error.statusCode = 503;
    throw error;
  }

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.detail || 'Dịch vụ YOLOv8 không thể phân tích ảnh.');
    error.statusCode = response.status === 503 ? 503 : 502;
    throw error;
  }
  if (!Number.isFinite(Number(result.overall_condition_percent))) {
    const error = new Error('Dịch vụ YOLOv8 trả về kết quả tình trạng không hợp lệ.');
    error.statusCode = 502;
    throw error;
  }

  return result;
}

async function analyzeWithSingleImageApi(images, productInfo = {}) {
  const profile = getCategoryProfile(productInfo);
  const effectiveConf = profile.effectiveConf;
  const minOverlap = profile.minOverlap;
  const maxAspect = profile.maxAspect;
  const maxBoxAreaRatio = profile.maxBoxAreaRatio;

  const results = await asyncMapLimit(images, YOLO_CONCURRENCY, async (image) => {
    const form = new FormData();
    const blob = new Blob([image.buffer], { type: image.mimeType || 'application/octet-stream' });
    form.append('file', blob, `${image.angle}.jpg`);

    let response;
    let targetUrl = YOLO_PREDICT_URL;
    try {
      response = await fetch(targetUrl, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
      // Nếu trả về 404 và URL kết thúc bằng /predict, thử fallback sang /api/predict hoặc ngược lại
      if (response.status === 404) {
        const altUrl = targetUrl.endsWith('/predict') && !targetUrl.endsWith('/api/predict')
          ? targetUrl.replace(/\/predict$/, '/api/predict')
          : (targetUrl.endsWith('/api/predict') ? targetUrl.replace(/\/api\/predict$/, '/predict') : null);
        if (altUrl) {
          const altResponse = await fetch(altUrl, {
            method: 'POST',
            body: form,
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
          });
          if (altResponse.ok) {
            response = altResponse;
            targetUrl = altUrl;
          }
        }
      }
    } catch (err) {
      const error = new Error(`Không kết nối được API model tại ${YOLO_PREDICT_URL}: ${err.message}`);
      error.statusCode = 503;
      throw error;
    }

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const errorMsg = result.message || result.detail || result.error || (typeof result === 'string' ? result : JSON.stringify(result)) || `HTTP ${response.status}`;
      console.error(`[YOLO] API model error trên góc ${image.angle} (HTTP ${response.status}):`, errorMsg);
      const error = new Error(`API model không thể phân tích ảnh: ${errorMsg}`);
      error.statusCode = response.status === 503 ? 503 : 502;
      throw error;
    }

    const rawList = Array.isArray(result.defects)
      ? result.defects
      : (Array.isArray(result.predictions)
          ? result.predictions
          : (Array.isArray(result.detections) ? result.detections : null));

    if (!rawList) {
      console.warn('[YOLO] API model response:', JSON.stringify(result).slice(0, 4000));
      const responseDetails = process.env.YOLO_DEBUG === 'true'
        ? ` Phản hồi API: ${JSON.stringify(result).slice(0, 4000)}`
        : '';
      const error = new Error(
        `API model trả về kết quả không hợp lệ cho ảnh ${image.angle}. ` +
        `JSON cần có mảng defects hoặc predictions hoặc detections.${responseDetails}`
      );
      error.statusCode = 502;
      throw error;
    }

    let imageWidth = Number(image.width);
    let imageHeight = Number(image.height);
    if (!Number.isFinite(imageWidth) || imageWidth <= 0 || !Number.isFinite(imageHeight) || imageHeight <= 0) {
      if (result.product_info?.image_width && result.product_info?.image_height) {
        imageWidth = Number(result.product_info.image_width);
        imageHeight = Number(result.product_info.image_height);
      } else {
        imageWidth = 1920;
        imageHeight = 1080;
      }
    }

    const validPredictions = rawList.filter(prediction => {
      const confidence = Number(prediction.confidence ?? prediction.conf ?? prediction.score);
      if (Number.isFinite(confidence) && confidence < effectiveConf) {
        return false;
      }

      // Lọc bỏ nếu vật thể nằm ngoài sản phẩm (dựa vào overlap_with_product của model)
      if (typeof prediction.overlap_with_product === 'number' && prediction.overlap_with_product < minOverlap) {
        return false;
      }

      const rawBox = Array.isArray(prediction.bbox) ? prediction.bbox : (Array.isArray(prediction.box) ? prediction.box : null);
      const bbox = Array.isArray(rawBox) && rawBox.length === 4
        ? rawBox.map(Number)
        : null;
      if (!bbox || !bbox.every(Number.isFinite)) return false;

      const [x1, y1, x2, y2] = bbox;
      const boxW = Math.max(0, x2 - x1);
      const boxH = Math.max(0, y2 - y1);
      // Chỉ loại bỏ nếu cả 2 cạnh đều < 2px hoặc cạnh dài nhất < 4px (nhiễu cảm biến)
      if ((boxW < 2 && boxH < 2) || Math.max(boxW, boxH) < 4) return false;

      // Lọc bỏ đường kẻ dài bất thường (chỉ loại nếu tỷ lệ cực đoan và chiếm phần lớn khung hình)
      const aspect = boxW / (boxH + 1e-6);
      if (aspect > maxAspect || aspect < (1 / maxAspect)) {
        if (Math.max(boxW, boxH) > Math.max(imageWidth, imageHeight) * 0.4) {
          return false;
        }
      }

      // Lọc bỏ box chiếm diện tích quá lớn so với profile danh mục
      const areaRatio = (boxW * boxH) / (imageWidth * imageHeight);
      if (areaRatio > maxBoxAreaRatio) return false;

      // Lọc bỏ box chạm sát rìa mép ngoài cùng (ngón tay, khung viền, cạnh bàn)
      if (FILTER_BORDER_MARGIN && isBorderArtifact(bbox, imageWidth, imageHeight)) {
        return false;
      }

      return true;
    });

    const defects = validPredictions.map(prediction => {
      const rawBox = Array.isArray(prediction.bbox) ? prediction.bbox : (Array.isArray(prediction.box) ? prediction.box : null);
      const bbox = rawBox.map(Number);
      const areaRatio = calculateBoxAreaRatio(bbox, imageWidth, imageHeight);
      const confidence = Number(prediction.confidence ?? prediction.conf ?? prediction.score);
      const rawClass = prediction.class_name || prediction.label || (prediction.class_id !== undefined ? String(prediction.class_id) : null);
      const defectClass = rawClass && rawClass !== '0' ? rawClass : 'scratch_small';
      const labelMap = {
        'crack': 'Vết nứt vỡ kính',
        'dent': 'Vết cấn móp',
        'peeling': 'Tróc sơn / tróc vỏ',
        'scratch_large': 'Vết xước lớn',
        'scratch_small': 'Vết xước'
      };
      const defectLabel = prediction.label || labelMap[defectClass] || 'Vết xước';

      return {
        angle: image.angle,
        class: defectClass,
        label: defectLabel,
        confidence: Number.isFinite(confidence) ? Number(confidence.toFixed(4)) : null,
        bbox: bbox.map(value => Number(value.toFixed(1))),
        area_percent: Number((areaRatio * 100).toFixed(3)),
        area_ratio: areaRatio,
        overlap_with_product: prediction.overlap_with_product ?? null,
        source_class_id: prediction.class_id ?? null,
        source_class_name: rawClass
      };
    });

    return {
      angle: image.angle,
      result,
      defects,
      visualization_image: result.visualizations?.result_image || (result.annotated_image ? `data:image/jpeg;base64,${result.annotated_image}` : null),
      product_detected: result.is_product_detected ?? true,
      product_info: result.product_info || null
    };
  });

  const defects = results.flatMap(item => item.defects);
  const score = scoreScratchDefects(defects);
  const sideNotes = Object.fromEntries(results.map(({ angle, result, defects: angleDefects }) => [
    angle,
    result.side_notes?.[angle] || (angleDefects.length ? `Phát hiện ${angleDefects.length} vết xước.` : 'Không phát hiện khuyết điểm.')
  ]));
  const issues = results.flatMap(({ angle, result, defects: angleDefects }) => {
    if (Array.isArray(result.issues) && result.issues.length) {
      return result.issues.map(issue => `Ảnh ${angle}: ${issue}`);
    }
    return angleDefects.length ? [`Ảnh ${angle}: phát hiện ${angleDefects.length} vết xước.`] : [];
  });

  return {
    overall_condition_percent: score.overall_condition_percent,
    condition_label: score.condition_label,
    defect_count: score.defect_count,
    total_defect_area_percent: score.total_defect_area_percent,
    detections_by_angle: Object.fromEntries(results.map(({ angle, defects: angleDefects }) => [
      angle,
      {
        count: angleDefects.length,
        defects: angleDefects
      }
    ])),
    visualizations_by_angle: Object.fromEntries(results.map(({ angle, visualization_image }) => [
      angle,
      visualization_image
    ])),
    product_info_by_angle: Object.fromEntries(results.map(({ angle, product_info, product_detected }) => [
      angle,
      { detected: product_detected, info: product_info }
    ])),
    defects: defects.map(({ area_ratio, ...defect }) => defect),
    side_notes: sideNotes,
    issues,
    model: 'External single-image prediction API',
    predictions_by_angle: Object.fromEntries(results.map(({ angle, result }) => [angle, result]))
  };
}

function calculateBoxAreaRatio([x1, y1, x2, y2], imageWidth, imageHeight) {
  const width = Math.max(0, Math.min(imageWidth, x2) - Math.max(0, x1));
  const height = Math.max(0, Math.min(imageHeight, y2) - Math.max(0, y1));
  return (width * height) / (imageWidth * imageHeight);
}

const ANGLE_WEIGHTS = {
  front: 1.3,
  top: 1.0,
  left: 1.0,
  right: 1.0,
  back: 0.8,
  bottom: 0.8
};

function scoreScratchDefects(defects) {
  const count = defects.length;
  const totalArea = defects.reduce(
    (sum, defect) => sum + Math.max(0, Math.min(1, defect.area_ratio)),
    0
  );
  const weightedArea = defects.reduce(
    (sum, defect) => sum + Math.max(0, Math.min(1, defect.area_ratio)) * (ANGLE_WEIGHTS[defect.angle] || 1.0),
    0
  );
  const weightedCount = defects.reduce(
    (sum, defect) => sum + (ANGLE_WEIGHTS[defect.angle] || 1.0),
    0
  );

  const severe = defects.some(defect => defect.area_ratio >= 0.15);
  const tinySideScratches = count >= 1 && count <= 2 && defects.every(
    defect => defect.area_ratio <= 0.005 && ['bottom', 'left', 'right', 'back'].includes(defect.angle)
  );

  let percent;
  if (count === 0) {
    percent = 98;
  } else if (severe) {
    percent = Math.max(20, Math.min(59, Math.round(59 - weightedArea * 100)));
  } else if (count >= 3 || totalArea >= 0.025) {
    percent = Math.max(60, Math.min(79, Math.round(79 - weightedCount * 2 - weightedArea * 100)));
  } else if (tinySideScratches) {
    percent = Math.max(80, Math.min(94, Math.round(94 - weightedArea * 200)));
  } else {
    percent = Math.max(60, Math.min(79, Math.round(79 - weightedCount * 2 - weightedArea * 100)));
  }

  return {
    overall_condition_percent: percent,
    condition_label: conditionLabelForPercent(percent),
    defect_count: count,
    total_defect_area_percent: Number((totalArea * 100).toFixed(2)),
    angle_weighted_score: true
  };
}

function conditionLabelForPercent(percent) {
  if (percent >= 95) return 'Như mới';
  if (percent >= 80) return 'Rất tốt';
  if (percent >= 60) return 'Khá';
  return 'Cũ';
}

module.exports = { analyzeCondition, getCategoryProfile };