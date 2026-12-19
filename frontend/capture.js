// capture.js — [Giao diện chụp & Tải ảnh] gửi tới [Backend Server/API]
const API_URL = (() => {
  if (typeof window !== 'undefined' && window.location) {
    // Nếu mở file trực tiếp (file:///) hoặc từ Live Server (port khác 4000), tự động trỏ về backend port 4000
    if (window.location.protocol === 'file:' || (window.location.port && window.location.port !== '4000')) {
      return 'http://localhost:4000/api/analyze';
    }
  }
  return '/api/analyze';
})();

const ANGLES = [
  { k: 'front', vi: 'Mặt trước', required: true },
  { k: 'back', vi: 'Mặt sau (đáy)', required: true },
  { k: 'top', vi: 'Cạnh trên', required: false },
  { k: 'bottom', vi: 'Cạnh dưới', required: false },
  { k: 'left', vi: 'Cạnh trái', required: false },
  { k: 'right', vi: 'Cạnh phải', required: false }
];

let shots = {};      // k -> {blob, url, width, height, qualityWarning}
let curIdx = 0;
let stream = null;
let activeSource = 'webcam';
let productInfo = {};

const $ = id => document.getElementById(id);
function toast(msg) {
  const t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2500);
}
function showView(id) { ['view-info', 'view-capture', 'view-loading', 'view-result'].forEach(v => $(v).style.display = v === id ? '' : 'none'); }
function setSteps(n) { ['st1', 'st2', 'st3'].forEach((s, i) => $(s).classList.toggle('on', i < n)); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// Thuật toán kiểm tra chất lượng ảnh trực tiếp trên Client (Blur & Brightness)
function inspectImageQuality(imageElement) {
  try {
    const testCanvas = document.createElement('canvas');
    const scale = Math.min(1, 400 / Math.max(imageElement.naturalWidth || 640, imageElement.naturalHeight || 480));
    testCanvas.width = Math.max(64, Math.round((imageElement.naturalWidth || 640) * scale));
    testCanvas.height = Math.max(48, Math.round((imageElement.naturalHeight || 480) * scale));
    const ctx = testCanvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(imageElement, 0, 0, testCanvas.width, testCanvas.height);
    const imgData = ctx.getImageData(0, 0, testCanvas.width, testCanvas.height);
    const data = imgData.data;

    let totalGray = 0;
    const gray = new Float32Array(testCanvas.width * testCanvas.height);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const g = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      gray[p] = g;
      totalGray += g;
    }
    const avgBrightness = totalGray / gray.length;

    // Tính Laplacian Variance để đo độ nét
    const w = testCanvas.width;
    const h = testCanvas.height;
    let lapSum = 0;
    let lapSqSum = 0;
    let count = 0;

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        const lap = Math.abs(
          4 * gray[idx] - gray[idx - 1] - gray[idx + 1] - gray[idx - w] - gray[idx + w]
        );
        lapSum += lap;
        lapSqSum += lap * lap;
        count++;
      }
    }

    const meanLap = lapSum / count;
    const lapVar = (lapSqSum / count) - (meanLap * meanLap);

    if (avgBrightness < 35) {
      return { ok: false, reason: 'Ảnh quá tối (thiếu sáng). Nên bật đèn hoặc chụp ở nơi sáng hơn.' };
    }
    if (avgBrightness > 225) {
      return { ok: false, reason: 'Ảnh bị lóa sáng/cháy sáng. Hãy tránh chiếu đèn trực diện.' };
    }
    if (lapVar < 45) {
      return { ok: false, reason: 'Ảnh có dấu hiệu mờ/rung tay. Hãy giữ chắc tay hoặc lấy nét lại.' };
    }
    return { ok: true, lapVar, avgBrightness };
  } catch (err) {
    return { ok: true };
  }
}

function checkReady() {
  const reqDone = ANGLES.filter(a => a.required).every(a => shots[a.k]);
  const totalDone = Object.keys(shots).length;
  const btn = $('go-analyze');
  if (btn) btn.disabled = !reqDone;

  const hint = $('grid-status-hint');
  if (hint) {
    if (!reqDone) {
      const missing = ANGLES.filter(a => a.required && !shots[a.k]).map(a => a.vi).join(' & ');
      hint.textContent = `Chưa đủ: Cần chụp ${missing}`;
      hint.style.color = '#ef4444';
    } else {
      hint.textContent = `Đã sẵn sàng phân tích (${totalDone}/6 góc) ✓`;
      hint.style.color = '#0891b2';
    }
  }
}

function buildGrid() {
  const g = $('grid6'); g.innerHTML = '';
  ANGLES.forEach((a, i) => {
    const d = document.createElement('div');
    const isDone = Boolean(shots[a.k]);
    const shot = shots[a.k];
    d.className = 'thumb' +
      (i === curIdx ? ' active' : '') +
      (isDone ? ' done' : '') +
      (!a.required ? ' optional' : '');

    let inner = '';
    if (isDone) {
      inner = `<img src="${shot.url}"><div class="lbl">${a.vi} ✓</div>`;
      if (shot.qualityWarning) {
        inner += `<div class="quality-warning" title="${escapeHtml(shot.qualityWarning)}">⚠️</div>`;
      }
    } else {
      inner = `<div class="empty">${i + 1}</div><div class="lbl">${a.vi}</div>`;
    }
    inner += `<span class="thumb-tag ${a.required ? 'req' : 'opt'}">${a.required ? 'Bắt buộc' : 'Tùy chọn'}</span>`;
    d.innerHTML = inner;

    d.onclick = () => { curIdx = i; updateBadge(); buildGrid(); };
    g.appendChild(d);
  });
  checkReady();
}

function updateBadge() {
  const a = ANGLES[curIdx];
  if (!a) return;
  const label = `${a.vi} (${a.required ? 'Bắt buộc' : 'Tùy chọn'})`;
  const camBadge = $('cam-badge');
  if (camBadge) camBadge.textContent = label;
  const uploadTarget = $('upload-target-name');
  if (uploadTarget) uploadTarget.textContent = label;

  const alertBox = $('quality-alert');
  if (alertBox) {
    const curShot = shots[a.k];
    if (curShot && curShot.qualityWarning) {
      alertBox.style.display = 'flex';
      alertBox.innerHTML = `⚠️ <b>Lưu ý chất lượng ảnh:</b> ${escapeHtml(curShot.qualityWarning)}`;
    } else {
      alertBox.style.display = 'none';
    }
  }
}

let selectedDeviceId = null;

async function enumerateCameras() {
  const row = $('cam-device-select-row');
  const sel = $('cam-select');
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videoDevices = devices.filter(d => d.kind === 'videoinput');
    if (videoDevices.length > 1 && row && sel) {
      row.style.display = 'flex';
      sel.innerHTML = videoDevices.map((d, i) =>
        `<option value="${escapeHtml(d.deviceId)}" ${d.deviceId === selectedDeviceId ? 'selected' : ''}>${escapeHtml(d.label || `Camera ${i + 1}`)}</option>`
      ).join('');
      sel.onchange = () => {
        selectedDeviceId = sel.value;
        stopCamera();
        startCamera();
      };
    } else if (row) {
      row.style.display = 'none';
    }
  } catch (err) {
    console.warn('Không thể liệt kê danh sách camera:', err);
  }
}

async function startCamera() {
  if (stream && stream.active) return;
  if (stream) {
    try { stream.getTracks().forEach(t => t.stop()); } catch {}
    stream = null;
  }
  const retryBtn = $('btn-retry-cam');
  const camBox = $('cam-box');

  // Đảm bảo cấu trúc camBox nguyên vẹn nếu trước đó bị ghi đè innerHTML
  if (!camBox.querySelector('video')) {
    camBox.innerHTML = `
      <video id="video" autoplay playsinline muted></video>
      <div class="cam-guide">
        <div class="cam-guide-box">
          <span class="guide-corner tl"></span>
          <span class="guide-corner tr"></span>
          <span class="guide-corner bl"></span>
          <span class="guide-corner br"></span>
          <div class="guide-hint">🎯 Đặt sản phẩm gọn trong khung định vị</div>
        </div>
      </div>
      <div class="cam-overlay"><div class="cam-badge" id="cam-badge"></div></div>
    `;
    updateBadge();
  }

  // Danh sách các cấu hình thử dần
  const constraintsList = [];
  if (selectedDeviceId) {
    constraintsList.push({ video: { deviceId: { exact: selectedDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    constraintsList.push({ video: { deviceId: { exact: selectedDeviceId } }, audio: false });
  } else if (window.__facingMode) {
    // Chỉ dùng facingMode khi người dùng bấm nút lật camera
    constraintsList.push({ video: { facingMode: { ideal: window.__facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    constraintsList.push({ video: { facingMode: { ideal: window.__facingMode } }, audio: false });
  } else {
    // Chế độ chuẩn cho webcam laptop / máy tính để bàn (tương thích mọi thiết bị)
    constraintsList.push({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    constraintsList.push({ video: { width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
  }
  // Fallback an toàn tuyệt đối
  constraintsList.push({ video: true, audio: false });

  let lastError = null;
  for (const constraints of constraintsList) {
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (stream) break;
    } catch (e) {
      lastError = e;
    }
  }

  if (stream) {
    const video = $('video');
    if (video) video.srcObject = stream;
    if (retryBtn) retryBtn.style.display = 'none';
    await enumerateCameras();
  } else {
    const errMsg = lastError?.name === 'NotReadableError'
      ? 'Camera đang bị ứng dụng khác (iVCam, Discord, OBS, Zoom...) chiếm dụng độc quyền (Device in use).'
      : (lastError?.name === 'NotAllowedError'
        ? 'Trình duyệt chưa được cấp quyền truy cập Camera.'
        : `Lỗi: ${lastError?.message || 'Không thể mở Camera'}`);

    camBox.innerHTML = `
      <div class="cam-err" style="padding:28px 16px;text-align:center;">
        <div style="font-size:32px;margin-bottom:8px;">⚠️</div>
        <b style="color:#ef4444;font-size:15px;">${escapeHtml(errMsg)}</b>
        <div style="font-size:13px;color:var(--text-sub);margin-top:8px;line-height:1.5;">
          • Nếu đang chạy phần mềm webcam ảo (như <b>iVCam</b>) hoặc ứng dụng gọi thoại (Discord, Zoom), hãy tắt bớt ứng dụng đó.<br>
          • Hoặc bạn có thể bấm tab <b>"📱 Chụp bằng Điện thoại"</b> hoặc <b>"📁 Tải ảnh từ máy tính"</b> để chọn ảnh chụp sẵn cực nhanh.
        </div>
      </div>
    `;
    if (retryBtn) {
      retryBtn.style.display = '';
      retryBtn.onclick = () => {
        stopCamera();
        startCamera();
      };
    }
  }
}

// Nút lật camera trước/sau cho webcam trực tiếp trên smartphone
if ($('btn-webcam-flip')) {
  $('btn-webcam-flip').onclick = () => {
    selectedDeviceId = null;
    window.__facingMode = (window.__facingMode === 'user') ? 'environment' : 'user';
    stopCamera();
    startCamera();
    toast(window.__facingMode === 'user' ? '🤳 Đã chuyển sang Camera trước' : '📷 Đã chuyển sang Camera sau');
  };
}

let activeSyncSessionId = null;
let syncPollInterval = null;

async function startPhoneSync(forceNew = false) {
  const qrImg = $('phone-qr-img');
  const statusEl = $('phone-sync-status');
  const linkEl = $('phone-mobile-url-link');
  const ipInput = $('input-custom-ip');

  if (!forceNew && activeSyncSessionId) {
    startPhonePolling();
    return;
  }
  if (statusEl) statusEl.textContent = '⏳ Đang khởi tạo mã QR đồng bộ...';
  try {
    let customHost = null;
    if (ipInput && ipInput.value.trim()) {
      const val = ipInput.value.trim();
      if (!val.includes(':') && window.location.port) {
        customHost = `${val}:${window.location.port}`;
      } else {
        customHost = val;
      }
    }
    const res = await fetch('/api/session/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(customHost ? { host: customHost } : {})
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Lỗi khởi tạo');

    activeSyncSessionId = data.sessionId;
    if (qrImg) qrImg.src = data.qrDataUrl;
    if (linkEl) {
      linkEl.href = data.mobileUrl;
      linkEl.textContent = data.mobileUrl;
    }
    if (ipInput && !ipInput.value) {
      if (window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
        ipInput.value = window.location.host;
      } else if (data.lanIp) {
        ipInput.value = data.lanIp;
      }
    }
    if (statusEl) statusEl.textContent = `⏳ Đang chờ kết nối (Mã: ${activeSyncSessionId.slice(0, 14)})...`;
    startPhonePolling();
  } catch (err) {
    if (statusEl) statusEl.textContent = '⚠️ Lỗi tạo mã QR: ' + err.message;
  }
}

if ($('btn-update-ip-qr')) {
  $('btn-update-ip-qr').onclick = () => {
    startPhoneSync(true);
    toast('🔄 Đã cập nhật mã QR theo IP mới!');
  };
}

function stopPhoneSync() {
  if (syncPollInterval) {
    clearInterval(syncPollInterval);
    syncPollInterval = null;
  }
}

function startPhonePolling() {
  stopPhoneSync();
  syncPollInterval = setInterval(pollPhoneSession, 2500);
}

async function pollPhoneSession() {
  if (!activeSyncSessionId || activeSource !== 'phone') return;
  try {
    const res = await fetch(`/api/session/${encodeURIComponent(activeSyncSessionId)}/status`);
    const data = await res.json();
    if (!res.ok || !data.success) return;

    const statusEl = $('phone-sync-status');
    if (data.count > 0) {
      if (statusEl) statusEl.textContent = `📱 Đã nhận ${data.count}/6 góc ảnh (${data.angles.join(', ')})!`;
      await fetchAndApplyPhonePhotos();
    } else {
      if (statusEl) statusEl.textContent = `⏳ Đang chờ điện thoại quét mã & tải ảnh lên...`;
    }
  } catch {}
}

async function fetchAndApplyPhonePhotos() {
  if (!activeSyncSessionId) return;
  try {
    const res = await fetch(`/api/session/${encodeURIComponent(activeSyncSessionId)}/photos`);
    const data = await res.json();
    if (!res.ok || !data.shots) return;

    let hasNew = false;
    for (const [angle, shotData] of Object.entries(data.shots)) {
      if (!shots[angle] || shots[angle]._rawSyncUrl !== shotData.dataUrl) {
        const fetchRes = await fetch(shotData.dataUrl);
        const blob = await fetchRes.blob();
        shots[angle] = {
          blob,
          url: URL.createObjectURL(blob),
          width: shotData.width || 1920,
          height: shotData.height || 1080,
          _rawSyncUrl: shotData.dataUrl
        };
        hasNew = true;
      }
    }
    if (hasNew) {
      buildGrid();
      updateBadge();
      checkReady();
      toast('📥 Đã đồng bộ ảnh mới từ điện thoại!');
    }
  } catch (err) {
    console.warn('Lỗi lấy ảnh từ session:', err);
  }
}

if ($('btn-refresh-qr')) {
  $('btn-refresh-qr').onclick = () => {
    startPhoneSync(true);
    toast('🔄 Đã tạo mã QR mới!');
  };
}
if ($('btn-manual-sync')) {
  $('btn-manual-sync').onclick = async () => {
    toast('⏳ Đang kiểm tra ảnh mới...');
    await pollPhoneSession();
  };
}

function stopCamera() {
  if (stream) {
    stream.getTracks().forEach(t => t.stop());
    stream = null;
  }
}

function switchSource(source) {
  activeSource = source;
  const isWebcam = source === 'webcam';
  const isPhone = source === 'phone';
  const isUpload = source === 'upload';

  $('tab-webcam').classList.toggle('active', isWebcam);
  if ($('tab-phone')) $('tab-phone').classList.toggle('active', isPhone);
  $('tab-upload').classList.toggle('active', isUpload);

  $('webcam-pane').style.display = isWebcam ? '' : 'none';
  if ($('phone-pane')) $('phone-pane').style.display = isPhone ? '' : 'none';
  $('upload-pane').style.display = isUpload ? '' : 'none';

  if (isWebcam) {
    stopPhoneSync();
    startCamera();
  } else if (isPhone) {
    stopCamera();
    startPhoneSync();
  } else {
    stopCamera();
    stopPhoneSync();
  }
}

$('tab-webcam').onclick = () => switchSource('webcam');
if ($('tab-phone')) $('tab-phone').onclick = () => switchSource('phone');
$('tab-upload').onclick = () => switchSource('upload');

function captureCurrent() {
  const video = $('video');
  if (!video.videoWidth) return toast('Camera chưa sẵn sàng, thử lại sau 1 giây.');
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth; canvas.height = video.videoHeight;
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);

  const img = new Image();
  img.onload = () => {
    const q = inspectImageQuality(img);
    canvas.toBlob(blob => {
      const k = ANGLES[curIdx].k;
      if (shots[k]) URL.revokeObjectURL(shots[k].url);
      shots[k] = {
        blob,
        url: URL.createObjectURL(blob),
        width: canvas.width,
        height: canvas.height,
        qualityWarning: !q.ok ? q.reason : null
      };

      if (!q.ok) {
        toast(`⚠️ Cảnh báo: ${q.reason}`);
      }

      if (curIdx < ANGLES.length - 1) curIdx++;
      updateBadge(); buildGrid();
    }, 'image/jpeg', 0.85);
  };
  img.src = canvas.toDataURL('image/jpeg', 0.85);
}

function processImageFile(file, angleIndex) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      return reject(new Error('Vui lòng chọn file hình ảnh hợp lệ (JPG, PNG, WEBP).'));
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const q = inspectImageQuality(img);
      const k = ANGLES[angleIndex].k;
      if (shots[k]) URL.revokeObjectURL(shots[k].url);
      shots[k] = {
        blob: file,
        url,
        width: img.naturalWidth || 1280,
        height: img.naturalHeight || 960,
        qualityWarning: !q.ok ? q.reason : null
      };
      if (!q.ok) {
        toast(`⚠️ Ảnh ${ANGLES[angleIndex].vi}: ${q.reason}`);
      }
      resolve();
    };
    img.onerror = () => reject(new Error('Không thể đọc file hình ảnh.'));
    img.src = url;
  });
}

// Single file selection
$('btn-choose-single').onclick = e => { e.stopPropagation(); $('file-single').click(); };
$('file-single').onchange = async e => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    await processImageFile(file, curIdx);
    if (curIdx < ANGLES.length - 1) curIdx++;
    updateBadge(); buildGrid();
    toast(`Đã lưu ảnh cho: ${ANGLES[curIdx > 0 ? curIdx - 1 : 0].vi}`);
  } catch (err) {
    toast(err.message);
  }
  e.target.value = '';
};

// Bulk files selection
$('btn-choose-bulk').onclick = e => { e.stopPropagation(); $('file-bulk').click(); };
$('file-bulk').onchange = async e => {
  const files = Array.from(e.target.files).slice(0, 6);
  if (!files.length) return;
  try {
    for (let i = 0; i < files.length; i++) {
      await processImageFile(files[i], i);
    }
    curIdx = Math.min(files.length, 5);
    updateBadge(); buildGrid();
    toast(`Đã tải lên ${files.length} ảnh!`);
  } catch (err) {
    toast(err.message);
  }
  e.target.value = '';
};

// Drag and drop on dropzone
const dropzone = $('dropzone');
dropzone.ondragover = e => { e.preventDefault(); dropzone.classList.add('dragover'); };
dropzone.ondragleave = () => dropzone.classList.remove('dragover');
dropzone.ondrop = async e => {
  e.preventDefault();
  dropzone.classList.remove('dragover');
  const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
  if (!files.length) return toast('Không tìm thấy file hình ảnh.');
  try {
    if (files.length === 1) {
      await processImageFile(files[0], curIdx);
      if (curIdx < ANGLES.length - 1) curIdx++;
      toast(`Đã tải ảnh cho: ${ANGLES[curIdx > 0 ? curIdx - 1 : 0].vi}`);
    } else {
      for (let i = 0; i < Math.min(6, files.length); i++) {
        await processImageFile(files[i], i);
      }
      curIdx = Math.min(files.length, 5);
      toast(`Đã tải ${Math.min(6, files.length)} ảnh!`);
    }
    updateBadge(); buildGrid();
  } catch (err) {
    toast(err.message);
  }
};
dropzone.onclick = () => $('file-single').click();

// Form thông số kỹ thuật động theo danh mục (Dynamic Specs Form)
function renderDynamicSpecs(category) {
  const box = $('dynamic-specs-box');
  if (!box) return;

  if (category === 'Điện thoại') {
    box.style.display = '';
    box.innerHTML = `
      <div style="font-weight:700;font-size:13px;color:var(--ink);margin-bottom:8px;">⚙️ Cấu hình điện thoại:</div>
      <div class="row">
        <div>
          <label style="font-size:12px;">Dung lượng bộ nhớ *</label>
          <select id="spec-storage">
            <option value="<128GB">Dưới 128 GB (&lt; 128GB)</option>
            <option value="128GB" selected>128 GB</option>
            <option value="256GB">256 GB</option>
            <option value="512GB">512 GB</option>
            <option value="1TB">1 TB</option>
          </select>
        </div>
        <div>
          <label style="font-size:12px;">Tình trạng Pin *</label>
          <select id="spec-battery">
            <option value="good" selected>Pin tốt (> 85%)</option>
            <option value="normal">Pin bình thường (80 - 85%)</option>
            <option value="poor">Pin chai (< 80% hoặc báo bảo trì)</option>
          </select>
        </div>
      </div>
    `;
  } else if (category === 'Laptop') {
    box.style.display = '';
    box.innerHTML = `
      <div style="font-weight:700;font-size:13px;color:var(--ink);margin-bottom:8px;">⚙️ Cấu hình Laptop:</div>
      <div class="row">
        <div>
          <label style="font-size:12px;">Bộ nhớ RAM</label>
          <select id="spec-ram">
            <option value="16GB" selected>16 GB</option>
            <option value="8GB">8 GB</option>
            <option value="32GB">32 GB+</option>
          </select>
        </div>
        <div>
          <label style="font-size:12px;">Tình trạng Pin</label>
          <select id="spec-laptop-battery">
            <option value="good" selected>Pin tốt (dùng trên 3 tiếng)</option>
            <option value="normal">Pin bình thường (1.5 - 3 tiếng)</option>
            <option value="poor">Chai nặng (phải cắm sạc liên tục)</option>
          </select>
        </div>
      </div>
    `;
  } else {
    box.style.display = 'none';
    box.innerHTML = '';
  }
}

function getCollectedSpecs() {
  const cat = $('p-cat') ? $('p-cat').value : '';
  const specs = {};
  if (cat === 'Điện thoại') {
    if ($('spec-storage')) specs.storage = $('spec-storage').value;
    if ($('spec-battery')) specs.batteryHealth = $('spec-battery').value;
  } else if (cat === 'Laptop') {
    if ($('spec-ram')) specs.ram = $('spec-ram').value;
    if ($('spec-laptop-battery')) specs.batteryHealth = $('spec-laptop-battery').value;
  }
  return specs;
}

if ($('p-cat')) {
  $('p-cat').onchange = () => renderDynamicSpecs($('p-cat').value);
  renderDynamicSpecs($('p-cat').value);
}

// Presets gợi ý đa dạng sản phẩm
if ($('preset-leobog')) {
  $('preset-leobog').onclick = () => {
    $('p-name').value = 'Bàn phím cơ LEOBOG HI75C PRO';
    $('p-cat').value = 'Bàn phím cơ';
    renderDynamicSpecs('Bàn phím cơ');
    $('p-price').value = '1450000';
    $('p-months').value = '2';
    $('p-note').value = 'Không trầy xước gì, các phím bấm và led phím vẫn hoạt động bình thường, fullbox đầy đủ phụ kiện.';
    toast('Đã chọn mẫu: Bàn phím cơ LEOBOG HI75C PRO');
  };
}

if ($('preset-laptop')) {
  $('preset-laptop').onclick = () => {
    $('p-name').value = 'Laptop Dell XPS 13';
    $('p-cat').value = 'Laptop';
    renderDynamicSpecs('Laptop');
    if ($('spec-ram')) $('spec-ram').value = '16GB';
    if ($('spec-laptop-battery')) $('spec-laptop-battery').value = 'good';
    $('p-price').value = '15000000';
    $('p-months').value = '12';
    $('p-note').value = 'Ngoại hình đẹp 98%, pin tốt, màn hình sáng đẹp không điểm chết, sạc cáp zin.';
    toast('Đã chọn mẫu: Laptop Dell XPS 13');
  };
}

if ($('preset-phone')) {
  $('preset-phone').onclick = () => {
    $('p-name').value = 'Điện thoại iPhone 13 128GB';
    $('p-cat').value = 'Điện thoại';
    renderDynamicSpecs('Điện thoại');
    if ($('spec-storage')) $('spec-storage').value = '128GB';
    if ($('spec-battery')) $('spec-battery').value = 'good';
    $('p-price').value = '11500000';
    $('p-months').value = '10';
    $('p-note').value = 'Bản quốc tế VN/A, pin 88%, FaceID nhạy, viền trầy xước rất nhẹ theo thời gian.';
    toast('Đã chọn mẫu: iPhone 13 128GB');
  };
}

if ($('preset-aula')) {
  $('preset-aula').onclick = () => {
    $('p-name').value = 'Bàn phím AULA F75';
    $('p-cat').value = 'Bàn phím cơ';
    renderDynamicSpecs('Bàn phím cơ');
    $('p-price').value = '950000';
    $('p-months').value = '3';
    $('p-note').value = 'Không trầy xước gì, các phím bấm và led phím vẫn hoạt động bình thường, đầy đủ phụ kiện.';
    toast('Đã chọn mẫu: Bàn phím AULA F75');
  };
}

$('go-capture').onclick = () => {
  const name = $('p-name').value.trim();
  if (!name) return toast('Vui lòng nhập tên sản phẩm.');
  productInfo = {
    name,
    category: $('p-cat').value,
    originalPrice: $('p-price').value || '',
    monthsUsed: $('p-months').value || '',
    specs: getCollectedSpecs(),
    note: $('p-note').value.trim()
  };
  setSteps(2); showView('view-capture'); buildGrid(); updateBadge();
  if (activeSource === 'webcam') startCamera();
};

$('back-info').onclick = () => { stopCamera(); setSteps(1); showView('view-info'); };
$('btn-shot').onclick = captureCurrent;

function setProgress(step, pct, label) {
  const fill = $('progress-fill');
  const pctEl = $('progress-pct');
  if (fill) fill.style.width = `${pct}%`;
  if (pctEl) pctEl.textContent = `${pct}%`;

  [1, 2, 3].forEach(i => {
    const el = $(`pipe-step-${i}`);
    const st = $(`pipe-status-${i}`);
    if (!el || !st) return;

    if (i < step) {
      el.className = 'pipeline-step done';
      st.textContent = '✓ Hoàn thành';
    } else if (i === step) {
      el.className = 'pipeline-step on';
      st.textContent = label || 'Đang xử lý…';
    } else {
      el.className = 'pipeline-step';
      st.textContent = 'Chờ…';
    }
  });
}

$('go-analyze').onclick = async () => {
  stopCamera();
  setSteps(3); showView('view-loading'); $('err-slot').innerHTML = '';

  // Bắt đầu chuỗi animation tiến trình
  setProgress(1, 25, 'Đang tải lên & chuẩn hóa…');
  let progressTimer = null;

  try {
    progressTimer = setTimeout(() => {
      setProgress(2, 60, 'YOLOv8 đang quét khuyết điểm…');
      progressTimer = setTimeout(() => {
        setProgress(3, 85, 'Đang đối chiếu giá thị trường…');
      }, 1200);
    }, 700);

    const result = await sendToBackend();

    clearTimeout(progressTimer);
    setProgress(3, 100, '✓ Hoàn tất');

    // Chờ 300ms để hiệu ứng 100% kịp mượt mà trước khi chuyển màn hình
    setTimeout(() => {
      renderResult(result);
      showView('view-result');
    }, 300);
  } catch (e) {
    if (progressTimer) clearTimeout(progressTimer);
    setSteps(2); showView('view-capture');
    if (activeSource === 'webcam') startCamera();
    $('err-slot').innerHTML = `<div class="err-box">Phân tích thất bại: ${escapeHtml(e.message || 'Lỗi không xác định')}</div>`;
  }
};

async function sendToBackend() {
  const form = new FormData();
  ANGLES.forEach(a => {
    if (shots[a.k]) {
      form.append(a.k, shots[a.k].blob, `${a.k}.jpg`);
      form.append(`${a.k}_width`, String(shots[a.k].width));
      form.append(`${a.k}_height`, String(shots[a.k].height));
    }
  });
  Object.entries(productInfo).forEach(([k, v]) => {
    if (typeof v === 'object' && v !== null) {
      form.append(k, JSON.stringify(v));
    } else {
      form.append(k, v);
    }
  });

  let resp;
  try {
    resp = await fetch(API_URL, { method: 'POST', body: form });
  } catch (err) {
    if (err.name === 'TypeError' || String(err.message).toLowerCase().includes('fetch')) {
      throw new Error(`Không thể kết nối đến Backend Server tại ${API_URL}. Vui lòng kiểm tra xem Backend đã được khởi động chưa (chạy lệnh: cd backend && npm start) và mở ứng dụng qua http://localhost:4000.`);
    }
    throw err;
  }
  let data = {};
  let rawText = '';
  try {
    rawText = await resp.text();
    data = JSON.parse(rawText);
  } catch {
    data = {};
  }
  if (!resp.ok) {
    const errorMsg = data.error || data.message || data.detail || (rawText && rawText.length < 250 && !rawText.includes('<html') ? rawText : `Máy chủ gặp sự cố phân tích (HTTP ${resp.status}). Vui lòng kiểm tra lại dịch vụ AI.`);
    throw new Error(errorMsg);
  }
  return data;
}

function ringColor(pct) {
  if (pct >= 80) return '#06b6d4';
  if (pct >= 60) return '#22b8a0';
  if (pct >= 40) return '#f0a92e';
  return '#e0654d';
}

function drawDefectCanvas(canvas, imgUrl, defects) {
  const ctx = canvas.getContext('2d');
  const img = new Image();
  img.onload = () => {
    canvas.width = img.naturalWidth || 640;
    canvas.height = img.naturalHeight || 480;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    if (!defects || !defects.length) return;

    const strokeScale = Math.max(3, Math.round(canvas.width / 260));
    const fontSize = Math.max(14, Math.round(canvas.width / 44));

    defects.forEach(defect => {
      const bbox = defect.bbox;
      if (!Array.isArray(bbox) || bbox.length !== 4) return;
      const [x1, y1, x2, y2] = bbox;
      const w = Math.max(0, x2 - x1);
      const h = Math.max(0, y2 - y1);

      // Khung viền đỏ
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = strokeScale;
      ctx.strokeRect(x1, y1, w, h);

      // Nền bán trong suốt
      ctx.fillStyle = 'rgba(239, 68, 68, 0.22)';
      ctx.fillRect(x1, y1, w, h);

      // Tag nhãn
      const confStr = defect.confidence ? ` ${(defect.confidence * 100).toFixed(0)}%` : '';
      const tagText = `${defect.label || 'Vết lỗi'}${confStr}`;
      ctx.font = `bold ${fontSize}px -apple-system, Segoe UI, Roboto, sans-serif`;
      const textMetrics = ctx.measureText(tagText);
      const tagW = textMetrics.width + 12;
      const tagH = fontSize * 1.35;
      const tagY = y1 >= tagH + 4 ? y1 - tagH - 4 : y1 + 4;

      ctx.fillStyle = '#ef4444';
      ctx.fillRect(x1, tagY, tagW, tagH);

      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(tagText, x1 + 6, tagY + tagH / 2);
    });
  };
  img.src = imgUrl;
}

window.dismissDefect = function(angleKey, defectIndex) {
  if (!window.__lastResult) return;
  const result = window.__lastResult;
  const angleDefects = (result.condition.defects || []).filter(d => d.angle === angleKey);
  const target = angleDefects[defectIndex];
  if (!target) return;

  const idx = result.condition.defects.indexOf(target);
  if (idx !== -1) {
    result.condition.defects.splice(idx, 1);
  }

  const remaining = result.condition.defects;
  const count = remaining.length;
  result.condition.defect_count = count;

  let newPct = 98;
  if (count === 0) {
    newPct = 98;
    result.condition.condition_label = 'Như mới';
  } else if (count <= 2) {
    newPct = 85;
    result.condition.condition_label = 'Rất tốt';
  } else {
    newPct = 70;
    result.condition.condition_label = 'Khá';
  }
  result.condition.overall_condition_percent = newPct;

  const remainingThisAngle = remaining.filter(d => d.angle === angleKey);
  if (result.condition.side_notes) {
    result.condition.side_notes[angleKey] = remainingThisAngle.length
      ? `Phát hiện ${remainingThisAngle.length} vết xước.`
      : 'Không phát hiện khuyết điểm.';
  }

  result.condition.issues = remaining.map(d => `Ảnh ${d.angle}: ${d.label || 'Vết xước'} chiếm ${d.area_percent || 0}% diện tích ảnh.`);

  if (result.price && result.price.marketReferences && result.price.marketReferences.length) {
    const avg = result.price.marketReferences.reduce((s, p) => s + p.price, 0) / result.price.marketReferences.length;
    const p2p = Math.round((avg * (newPct / 100)) / 1000) * 1000;
    result.price.suggestedPrice = p2p;
    if (result.price.p2pPrice) result.price.p2pPrice.suggested = p2p;
    if (result.price.instantBuyPrice) result.price.instantBuyPrice.suggested = Math.round((p2p * 0.82) / 1000) * 1000;
    result.price.priceRange = {
      min: Math.round((p2p * 0.85) / 1000) * 1000,
      max: Math.round((p2p * 1.1) / 1000) * 1000
    };
  } else if (result.product && result.product.originalPrice) {
    const p2p = Math.round((Number(result.product.originalPrice) * (newPct / 100)) / 1000) * 1000;
    result.price.suggestedPrice = p2p;
    if (result.price.p2pPrice) result.price.p2pPrice.suggested = p2p;
    if (result.price.instantBuyPrice) result.price.instantBuyPrice.suggested = Math.round((p2p * 0.82) / 1000) * 1000;
    result.price.priceRange = {
      min: Math.round((p2p * 0.85) / 1000) * 1000,
      max: Math.round((p2p * 1.15) / 1000) * 1000
    };
  }

  renderResult(result);
  $('zoom-modal').style.display = 'none';
  toast('Đã loại bỏ nhận diện sai! Tình trạng & giá đã được tính lại.');
};

function openZoomModal(angle, defects, sideNote) {
  $('modal-title').textContent = `Chi tiết kiểm tra: ${angle.vi}`;
  const wrap = $('modal-canvas-wrap');
  wrap.innerHTML = '';
  const canvas = document.createElement('canvas');
  wrap.appendChild(canvas);

  const vizImg = window.__lastResult?.condition?.visualizations_by_angle?.[angle.k];
  const shot = shots[angle.k];
  const imgSrc = vizImg || (shot ? shot.url : null);
  if (imgSrc) {
    drawDefectCanvas(canvas, imgSrc, vizImg ? [] : defects);
  }

  const defectCount = defects ? defects.length : 0;
  const defectRows = (defects || []).map((d, index) => `
    <div class="modal-defect-row">
      <div><b>Vết #${index + 1}:</b> ${escapeHtml(d.label || 'Vết xước')} (${d.area_percent || 0}% diện tích${d.confidence ? ', độ tin cậy ' + (d.confidence * 100).toFixed(0) + '%' : ''})</div>
      <button type="button" class="btn-dismiss-defect" onclick="dismissDefect('${angle.k}', ${index})">✕ Bỏ qua vết này (vật xung quanh)</button>
    </div>
  `).join('');

  $('modal-details').innerHTML = `
    <b>Góc chụp:</b> ${angle.vi} (${angle.k})<br>
    <b>Tình trạng phát hiện:</b> ${defectCount > 0 ? `<span style="color:#b91c1c;font-weight:700">⚠️ Phát hiện ${defectCount} khuyết điểm</span>` : '<span style="color:#15803d;font-weight:700">✅ Sạch, không có khuyết điểm</span>'}<br>
    <b>Nhận xét AI:</b> ${escapeHtml(sideNote || 'Không có ghi chú thêm.')}
    ${defectCount > 0 ? '<div style="margin-top:10px"><b>Danh sách khuyết điểm (bấm nếu AI nhận nhầm đồ đạc):</b>' + defectRows + '</div>' : ''}
  `;
  $('zoom-modal').style.display = 'flex';
}

$('modal-close-btn').onclick = () => $('zoom-modal').style.display = 'none';
$('modal-backdrop').onclick = () => $('zoom-modal').style.display = 'none';

function renderResult(data) {
  const { product, condition, price } = data;
  $('res-name').textContent = product.name + ' · ' + product.category;

  const pct = Math.max(0, Math.min(100, Number(condition.overall_condition_percent) || 0));
  const col = ringColor(pct);
  $('ring').style.background = `conic-gradient(${col} ${pct * 3.6}deg, #e7f7fa 0deg)`;
  $('ring').innerHTML = `<div style="position:absolute;inset:8px;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center;flex-direction:column"><b style="color:${col}">${pct}%</b></div>`;
  $('cond-label').textContent = condition.condition_label || '';
  $('cond-label').style.color = col;

  const fmt = n => n == null ? '—' : Number(n).toLocaleString('vi-VN') + ' đ';

  // 2 Mức giá: Thu mua ngay vs Tự đăng bán
  const instantPrice = price.instantBuyPrice?.suggested || Math.round((price.suggestedPrice * 0.82) / 1000) * 1000;
  const p2pPriceVal = price.p2pPrice?.suggested || price.suggestedPrice;

  $('price-instant').textContent = fmt(instantPrice);
  $('price-p2p').textContent = fmt(p2pPriceVal);

  if (price.priceRange) {
    $('price-range').textContent = `Khoảng đề xuất: ${fmt(price.priceRange.min)} – ${fmt(price.priceRange.max)}${price.basis ? ' · ' + price.basis : ''}`;
  }

  // Hiển thị tóm tắt các hệ số tác động (factors)
  const factorsBar = $('factors-bar');
  const factorsContent = $('factors-content');
  if (price.factors && price.factors.summary) {
    factorsBar.style.display = 'flex';
    factorsContent.textContent = `${price.factors.summary} (Hệ số quy đổi: x${price.factors.multiplier})`;
  } else {
    factorsBar.style.display = 'none';
  }

  // Hiển thị bảng phân rã chiết tính giá minh bạch (Explainable Valuation)
  const breakdownCard = $('breakdown-card');
  const breakdownList = $('breakdown-list');
  const breakdownTotal = $('breakdown-total');
  const breakdown = price.valuationBreakdown;

  if (breakdownCard && breakdown && Array.isArray(breakdown.items) && breakdown.items.length) {
    breakdownCard.style.display = 'block';
    breakdownList.innerHTML = breakdown.items.map(item => `
      <div class="breakdown-row ${item.type || 'base'}">
        <span class="breakdown-row-label">
          ${item.type === 'plus' ? '➕' : (item.type === 'minus' ? '➖' : '📌')} ${escapeHtml(item.label)}
        </span>
        <span class="breakdown-row-val">${escapeHtml(item.formatted)}</span>
      </div>
    `).join('');

    breakdownTotal.innerHTML = `
      <span>Giá đề xuất thanh lý P2P:</span>
      <span class="breakdown-total-price">${fmt(breakdown.p2pFinal || p2pPriceVal)}</span>
    `;
  } else if (breakdownCard) {
    breakdownCard.style.display = 'none';
  }

  const integrity = price.priceIntegrity || {};
  const warning = $('price-warning');
  if (warning) {
    warning.hidden = !integrity.isSuspicious;
    warning.textContent = integrity.isSuspicious
      ? `Cảnh báo: Giá người bán khai báo (${fmt(integrity.declaredPrice)}) có dấu hiệu khai khống. ${integrity.warning || ''} Hệ thống đã loại giá này khỏi phép tính và dùng giá thị trường để đề xuất.`
      : '';
  }

  // Render visual Bounding Box grid (chỉ render các góc có ảnh cung cấp)
  const resGrid = $('result-grid6');
  resGrid.innerHTML = '';
  ANGLES.filter(angle => shots[angle.k]).forEach(angle => {
    const angleDefects = (condition.defects || []).filter(d => d.angle === angle.k);
    const sideNote = condition.side_notes?.[angle.k] || '';
    const hasDefects = angleDefects.length > 0;

    const card = document.createElement('div');
    card.className = 'result-card';
    card.onclick = () => openZoomModal(angle, angleDefects, sideNote);

    const canvas = document.createElement('canvas');
    const vizImg = condition.visualizations_by_angle?.[angle.k];
    const imgSrc = vizImg || (shots[angle.k] ? shots[angle.k].url : null);
    if (imgSrc) {
      drawDefectCanvas(canvas, imgSrc, vizImg ? [] : angleDefects);
    }

    const info = document.createElement('div');
    info.className = 'result-card-info';
    info.innerHTML = `
      <span class="result-card-name">${angle.vi}</span>
      ${hasDefects ? `<span class="badge-defect">⚠️ ${angleDefects.length} lỗi</span>` : `<span class="badge-clean">✅ Sạch</span>`}
    `;

    card.appendChild(canvas);
    card.appendChild(info);
    resGrid.appendChild(card);
  });

  const labelVi = { front: 'Mặt trước', back: 'Mặt sau', left: 'Bên trái', right: 'Bên phải', top: 'Cạnh trên', bottom: 'Cạnh dưới' };
  $('side-list').innerHTML = Object.entries(condition.side_notes || {})
    .map(([k, v]) => `<div class="side-item"><b>${labelVi[k] || k}</b>${escapeHtml(v)}</div>`).join('');

  $('issues-list').innerHTML = (condition.issues && condition.issues.length ? condition.issues : ['Không phát hiện lỗi đáng kể'])
    .map(i => `<li>${escapeHtml(i)}</li>`).join('');

  // Render Market References (Websosanh & Chợ Tốt)
  const refs = price.marketReferences || [];
  const refSection = $('market-ref-section');
  const refList = $('market-refs-list');
  const summaryCards = $('market-summary-cards');

  if (refs.length > 0 || price.brandNewReference || price.usedReference) {
    refSection.style.display = '';

    // Hiển thị thẻ tóm tắt 2 mốc giá thị trường
    if (summaryCards) {
      const bn = price.brandNewReference;
      const us = price.usedReference;
      summaryCards.innerHTML = `
        <div style="flex:1;background:rgba(6,182,212,0.08);border:1px solid rgba(6,182,212,0.25);border-radius:10px;padding:12px;">
          <div style="font-size:12px;color:var(--cyan-d);font-weight:600;margin-bottom:4px;">🌐 MỐC GIÁ MỚI 100% (${bn ? bn.source.toUpperCase() : 'THỊ TRƯỜNG'})</div>
          <div style="font-size:18px;font-weight:700;color:var(--text-main);">${bn ? fmt(bn.averagePrice) : 'Chưa có dữ liệu'}</div>
          <div style="font-size:11px;color:var(--text-sub);margin-top:2px;">Mốc neo tính khấu hao ban đầu</div>
        </div>
        <div style="flex:1;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.25);border-radius:10px;padding:12px;">
          <div style="font-size:12px;color:#d97706;font-weight:600;margin-bottom:4px;">📦 GIÁ ĐỒ CŨ THỰC TẾ (${us ? us.source.toUpperCase() : 'CHỢ TỐT'})</div>
          <div style="font-size:18px;font-weight:700;color:var(--text-main);">${us ? fmt(us.averagePrice) : 'Chưa có dữ liệu'}</div>
          <div style="font-size:11px;color:var(--text-sub);margin-top:2px;">Giá người dùng đang trao đổi</div>
        </div>
      `;
    }

    refList.innerHTML = refs.slice(0, 8).map(ref => {
      const isNew = ref.source === 'websosanh' || ref.source === 'tiki' || ref.source === 'shopee';
      const badgeText = isNew ? 'MÁY MỚI' : 'ĐỒ CŨ';
      const badgeStyle = isNew
        ? 'background:#e0f2fe;color:#0369a1;border:1px solid #bae6fd;'
        : 'background:#fef3c7;color:#b45309;border:1px solid #fde68a;';

      return `
        <div class="market-item">
          <div class="market-info">
            <div class="market-name">
              <span style="display:inline-block;font-size:10px;font-weight:700;padding:2px 6px;border-radius:4px;margin-right:6px;${badgeStyle}">${badgeText}</span>
              ${escapeHtml(ref.name)}
            </div>
            <div class="market-meta">Nguồn: ${escapeHtml(ref.source ? ref.source.toUpperCase() : 'MARKET')} · ${ref.productUrl && !ref.productUrl.startsWith('manual://') ? `<a href="${escapeHtml(ref.productUrl)}" target="_blank" class="market-link" style="color:var(--cyan-d);text-decoration:underline">Xem tin đăng ↗</a>` : 'Dữ liệu lưu trữ'}</div>
          </div>
          <div class="market-price">${fmt(ref.price)}</div>
        </div>
      `;
    }).join('');
  } else {
    refSection.style.display = 'none';
  }

  window.__lastResult = data;
}

$('btn-copy').onclick = async () => {
  try { await navigator.clipboard.writeText(JSON.stringify(window.__lastResult, null, 2)); toast('Đã sao chép kết quả!'); }
  catch (e) { toast('Không thể sao chép tự động.'); }
};

$('btn-restart').onclick = () => {
  Object.values(shots).forEach(s => URL.revokeObjectURL(s.url));
  shots = {}; curIdx = 0; productInfo = {};
  $('p-name').value = ''; $('p-price').value = ''; $('p-months').value = ''; $('p-note').value = '';
  $('go-analyze').disabled = true;
  setProgress(1, 0, 'Chờ…');
  setSteps(1); showView('view-info');
};

// ==========================================
// Phase 2: Call to Action (CTA) & Certificate
// ==========================================

// 1. Modal Bán ngay cho UniMart
$('btn-sell-now').onclick = () => {
  if (!window.__lastResult) return;
  const p = window.__lastResult.product;
  const pr = window.__lastResult.price;
  const instantPrice = pr.instantBuyPrice?.suggested || Math.round((pr.suggestedPrice * 0.82) / 1000) * 1000;
  const fmt = n => Number(n).toLocaleString('vi-VN') + ' đ';

  $('modal-product-name').textContent = p.name;
  $('modal-product-price').textContent = fmt(instantPrice);
  $('instant-sell-modal').style.display = 'flex';
};

$('instant-sell-close').onclick = () => $('instant-sell-modal').style.display = 'none';
$('instant-sell-backdrop').onclick = () => $('instant-sell-modal').style.display = 'none';

$('btn-submit-sell').onclick = async () => {
  const name = $('sell-name').value.trim();
  const phone = $('sell-phone').value.trim();
  const addr = $('sell-address').value.trim();
  if (!name || !phone || !addr) {
    return toast('Vui lòng điền đầy đủ thông tin để UniMart hỗ trợ thu mua.');
  }

  const submitBtn = $('btn-submit-sell');
  const oldText = submitBtn.textContent;
  submitBtn.disabled = true;
  submitBtn.textContent = '⏳ Đang gửi yêu cầu...';

  try {
    const r = window.__lastResult || {};
    const p = r.product || {};
    const pr = r.price || {};
    const p2pSuggested = pr.p2pPrice?.suggested || pr.suggestedPrice || 0;
    const instantPrice = pr.instantBuyPrice?.suggested || Math.round(p2pSuggested * 0.8);

    const res = await fetch('/api/buy-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        certId: r.certId || null,
        customerName: name,
        phone,
        address: addr,
        productName: p.name || 'Sản phẩm đã thẩm định',
        instantBuyPrice: instantPrice
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gửi yêu cầu thất bại');

    $('instant-sell-modal').style.display = 'none';
    toast('🎉 Đã ghi nhận yêu cầu thu mua! Chuyên viên UniMart sẽ liên hệ bạn trong 15 phút.');
    $('sell-name').value = ''; $('sell-phone').value = ''; $('sell-address').value = '';
  } catch (err) {
    toast('⚠️ Lỗi: ' + err.message);
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = oldText;
  }
};

// 2. Modal Tạo bài đăng thanh lý P2P
$('btn-copy-post').onclick = () => {
  if (!window.__lastResult) return;
  const r = window.__lastResult;
  const p = r.product;
  const cond = r.condition;
  const pr = r.price;
  const fmt = n => Number(n).toLocaleString('vi-VN') + ' đ';
  const p2pSuggested = pr.p2pPrice?.suggested || pr.suggestedPrice;
  const rangeMin = pr.priceRange?.min || Math.round(p2pSuggested * 0.9);
  const rangeMax = pr.priceRange?.max || Math.round(p2pSuggested * 1.1);

  const postText = `[CẦN PASS] ${p.name}
━━━━━━━━━━━━━━━━━━━━
✨ Tình trạng kiểm định AI: ${cond.overall_condition_percent}% (${cond.condition_label || 'Tốt'})
📋 Danh mục: ${p.category}
⏱️ Thời gian đã sử dụng: ${p.monthsUsed ? p.monthsUsed + ' tháng' : 'Đã qua sử dụng'}
📝 Ghi chú: ${p.note || 'Máy hoạt động tốt, đầy đủ chức năng cơ bản'}
🔍 Ngoại hình chi tiết: ${cond.defect_count > 0 ? `Có ${cond.defect_count} vết cấn/xước nhẹ, không ảnh hưởng chức năng.` : 'Không trầy xước, ngoại hình đẹp.'}

💰 GIÁ THANH LÝ: ${fmt(p2pSuggested)} (Khoảng thương lượng: ${fmt(rangeMin)} - ${fmt(rangeMax)})
📍 Khu vực: TP.HCM / Hà Nội (ưu tiên GDTT kiểm tra trực tiếp)
👉 Có chứng nhận thẩm định ngoại hình độc quyền bởi UniMart CV AI. Anh em nhiệt tình có bớt xăng xe!`;

  $('p2p-post-content').value = postText;
  $('p2p-post-modal').style.display = 'flex';
};

$('p2p-post-close').onclick = () => $('p2p-post-modal').style.display = 'none';
$('p2p-post-backdrop').onclick = () => $('p2p-post-modal').style.display = 'none';

$('btn-copy-post-text').onclick = async () => {
  const text = $('p2p-post-content').value;
  try {
    await navigator.clipboard.writeText(text);
    toast('📋 Đã sao chép nội dung bài đăng vào khay nhớ tạm!');
  } catch (err) {
    toast('Không thể tự động sao chép, vui lòng copy thủ công.');
  }
};

// 3. Tải Phiếu chứng nhận kiểm định AI (Digital Certificate)
$('btn-download-cert').onclick = async () => {
  if (!window.__lastResult) return;
  toast('⏳ Đang tạo phiếu chứng nhận kiểm định AI...');
  try {
    await generateInspectionCertificate(window.__lastResult);
  } catch (err) {
    console.error('Cert error:', err);
    toast('Không thể tạo phiếu chứng nhận: ' + err.message);
  }
};

async function generateInspectionCertificate(data) {
  const canvas = $('cert-canvas');
  const ctx = canvas.getContext('2d');
  canvas.width = 900;
  canvas.height = 1200;

  // Nền & Khung
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Background Header Gradient
  const grad = ctx.createLinearGradient(0, 0, canvas.width, 160);
  grad.addColorStop(0, '#0891b2');
  grad.addColorStop(1, '#06b6d4');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, 140);

  // Header Text
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px -apple-system, Segoe UI, Roboto, sans-serif';
  ctx.fillText('UNIMART · CHỨNG NHẬN KIỂM ĐỊNH AI', 40, 60);

  ctx.font = '14px -apple-system, Segoe UI, Roboto, sans-serif';
  ctx.fillStyle = '#cffafe';
  const certId = data.certId || ('UM-' + Date.now().toString(36).toUpperCase() + '-' + Math.floor(Math.random() * 899 + 100));
  ctx.fillText(`MÃ KIỂM ĐỊNH: ${certId}  ·  NGÀY: ${new Date().toLocaleDateString('vi-VN')}`, 40, 95);

  // Huy hiệu góc phải
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  ctx.beginPath();
  ctx.roundRect(canvas.width - 200, 35, 160, 70, 12);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText('HỆ THỐNG XÁC THỰC', canvas.width - 190, 60);
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('YOLOv8 + CV AI', canvas.width - 190, 85);

  // Box Tên sản phẩm & Điểm số
  const { product, condition, price } = data;
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(40, 165, canvas.width - 80, 130, 16);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#0f2830';
  ctx.font = 'bold 24px -apple-system, Segoe UI, Roboto, sans-serif';
  ctx.fillText(product.name, 60, 208);

  ctx.font = '14px sans-serif';
  ctx.fillStyle = '#64748b';
  ctx.fillText(`Danh mục: ${product.category}  |  Đã sử dụng: ${product.monthsUsed ? product.monthsUsed + ' tháng' : 'Đã dùng'}  |  Kiểm định: UniMart CV`, 60, 240);

  const fmt = n => Number(n).toLocaleString('vi-VN') + ' đ';
  const p2pSuggested = price.p2pPrice?.suggested || price.suggestedPrice;
  ctx.font = 'bold 16px sans-serif';
  ctx.fillStyle = '#0891b2';
  ctx.fillText(`Giá đề xuất AI: ${fmt(p2pSuggested)}`, 60, 272);

  // Điểm số Circle Badge
  const pct = condition.overall_condition_percent || 90;
  ctx.fillStyle = '#ecfeff';
  ctx.beginPath();
  ctx.arc(canvas.width - 115, 230, 48, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#06b6d4';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = '#0891b2';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${pct}%`, canvas.width - 115, 230);
  ctx.font = 'bold 11px sans-serif';
  ctx.fillText(condition.condition_label || 'Tốt', canvas.width - 115, 250);
  ctx.textAlign = 'left';

  // Ghép các ảnh thực tế có khuyết điểm
  ctx.fillStyle = '#0f2830';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('ẢNH CHỤP THỰC TẾ & VÙNG KHUYẾT ĐIỂM:', 40, 335);

  const activeAngles = ANGLES.filter(a => shots[a.k]).slice(0, 4);
  const imgW = (canvas.width - 80 - 20) / 2;
  const imgH = 240;

  for (let i = 0; i < activeAngles.length; i++) {
    const angle = activeAngles[i];
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = 40 + col * (imgW + 20);
    const y = 355 + row * (imgH + 30);

    ctx.fillStyle = '#051419';
    ctx.beginPath();
    ctx.roundRect(x, y, imgW, imgH, 10);
    ctx.fill();

    const shot = shots[angle.k];
    if (shot) {
      await drawAngleToCertCanvas(ctx, shot.url, x, y, imgW, imgH, (condition.defects || []).filter(d => d.angle === angle.k));
    }

    // Label góc chụp
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(x, y + imgH - 28, imgW, 28);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(`${angle.vi} (${angle.k})`, x + 10, y + imgH - 10);
  }

  // Lấy ảnh QR Code xác thực từ máy chủ dẫn tới trang verify/:certId
  let qrImg = null;
  try {
    const verifyUrl = `${window.location.origin}/verify/${certId}`;
    const qrRes = await fetch('/qr?text=' + encodeURIComponent(verifyUrl) + '&width=240');
    const qrData = await qrRes.json();
    if (qrData.dataUrl) {
      qrImg = await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = qrData.dataUrl;
      });
    }
  } catch (qrErr) {
    console.warn('Lỗi lấy QR:', qrErr);
  }

  // Bảng tóm tắt kết quả kiểm tra + Khối QR Code chống giả mạo
  const summaryY = 355 + Math.ceil(activeAngles.length / 2) * (imgH + 30) + 15;
  const summaryW = qrImg ? (canvas.width - 80 - 160) : (canvas.width - 80);

  ctx.fillStyle = '#f1f5f9';
  ctx.beginPath();
  ctx.roundRect(40, summaryY, summaryW, 160, 12);
  ctx.fill();

  ctx.fillStyle = '#0f2830';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText('CHI TIẾT ĐÁNH GIÁ CHẤT LƯỢNG NGOẠI HÌNH:', 60, summaryY + 30);

  ctx.font = '13px sans-serif';
  ctx.fillStyle = '#334155';
  const defectCount = condition.defect_count || 0;
  ctx.fillText(`• Tổng số lỗi phát hiện: ${defectCount > 0 ? defectCount + ' vết (đã khoanh đỏ trên ảnh)' : '0 (Không có vết trầy xước/cấn móp)'}`, 60, summaryY + 60);
  ctx.fillText(`• Tỷ lệ diện tích lỗi bề mặt: ${condition.total_defect_area_percent || 0}%`, 60, summaryY + 85);
  ctx.fillText(`• Cơ sở dữ liệu tham chiếu: Shopee Market Feed + Seed Database UniMart`, 60, summaryY + 110);
  ctx.fillText(`• Kết luận: Sản phẩm đủ điều kiện giao dịch theo chuẩn UniMart CV Verified.`, 60, summaryY + 135);

  // Vẽ Khối QR Code nếu có
  if (qrImg) {
    const qrBoxX = canvas.width - 40 - 145;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(qrBoxX, summaryY, 145, 160, 12);
    ctx.fill();
    ctx.stroke();

    ctx.drawImage(qrImg, qrBoxX + 15, summaryY + 12, 115, 115);

    ctx.fillStyle = '#0891b2';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('QUÉT TRA CỨU GỐC', qrBoxX + 72.5, summaryY + 140);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '8.5px sans-serif';
    ctx.fillText('CHỐNG PHOTOSHOP', qrBoxX + 72.5, summaryY + 152);
    ctx.textAlign = 'left';
  }

  // Footer & Watermark
  ctx.fillStyle = '#94a3b8';
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Phiếu kiểm định được tạo tự động bởi UniMart Computer Vision AI · Bảo mật & Chống gian lận hình ảnh', canvas.width / 2, canvas.height - 30);
  ctx.textAlign = 'left';

  // Tải ảnh về
  const link = document.createElement('a');
  link.download = `UniMart_Certificate_${product.name.replace(/[^a-zA-Z0-9]/g, '_')}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
  toast('✅ Đã xuất và tải phiếu chứng nhận kiểm định AI (PNG)!');
}

function drawAngleToCertCanvas(ctx, imgUrl, x, y, w, h, defects) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 10);
      ctx.clip();
      ctx.drawImage(img, x, y, w, h);

      if (defects && defects.length) {
        const scaleX = w / (img.naturalWidth || w);
        const scaleY = h / (img.naturalHeight || h);
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2.5;
        ctx.fillStyle = 'rgba(239,68,68,0.25)';

        defects.forEach(d => {
          if (Array.isArray(d.bbox) && d.bbox.length === 4) {
            const bx = x + d.bbox[0] * scaleX;
            const by = y + d.bbox[1] * scaleY;
            const bw = (d.bbox[2] - d.bbox[0]) * scaleX;
            const bh = (d.bbox[3] - d.bbox[1]) * scaleY;
            ctx.strokeRect(bx, by, bw, bh);
            ctx.fillRect(bx, by, bw, bh);
          }
        });
      }
      ctx.restore();
      resolve();
    };
    img.onerror = () => resolve();
    img.src = imgUrl;
  });
}

