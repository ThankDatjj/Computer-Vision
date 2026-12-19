// routes/session.js — Đồng bộ phiên chụp ảnh từ camera điện thoại (Cross-Device QR Sync)
const express = require('express');
const router = express.Router();
const multer = require('multer');
const QRCode = require('qrcode');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 } // 15MB cho camera điện thoại độ phân giải cao
});

// Lưu trữ phiên tạm thời trong bộ nhớ (hết hạn sau 30 phút)
const syncSessions = new Map();

const os = require('os');

function getLanIp() {
  if (process.env.HOST_IP) return process.env.HOST_IP;
  const interfaces = os.networkInterfaces();

  // Ưu tiên 1: Tìm interface Wi-Fi hoặc WLAN thực sự
  for (const name of Object.keys(interfaces)) {
    if (/^wi-fi$|^wlan$/i.test(name.trim())) {
      for (const iface of interfaces[name]) {
        if (iface.family === 'IPv4' && !iface.internal) {
          return iface.address;
        }
      }
    }
  }

  // Ưu tiên 2: Tìm Ethernet / LAN thực sự (bỏ qua virtual, radmin, vEthernet, hotspot 192.168.137.x)
  for (const name of Object.keys(interfaces)) {
    const isVirtual = /\*|radmin|vpn|virtual|loopback|docker|vethernet|hamachi/i.test(name);
    if (!isVirtual) {
      for (const iface of interfaces[name]) {
        if (iface.family === 'IPv4' && !iface.internal && !iface.address.startsWith('192.168.137.')) {
          return iface.address;
        }
      }
    }
  }

  // Fallback: Tìm bất kỳ IPv4 nào không phải internal
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

function cleanupOldSessions() {
  const now = Date.now();
  for (const [id, sess] of syncSessions.entries()) {
    if (now - sess.createdAt > 30 * 60 * 1000) {
      syncSessions.delete(id);
    }
  }
}

function resolveMobileUrl(req, sessionId, lanIp = getLanIp()) {
  const publicBaseUrl = process.env.PUBLIC_BASE_URL || process.env.PUBLIC_URL;
  if (publicBaseUrl) {
    const base = publicBaseUrl.replace(/\/+$/, '');
    return `${base}/mobile-capture.html?session=${sessionId}`;
  }

  let rawHost = (req.body && req.body.host) || (req.query && req.query.host) || (req.headers && req.headers['x-forwarded-host']) || (typeof req.get === 'function' ? req.get('host') : req.headers?.host) || '';
  let protocol = (req.headers && req.headers['x-forwarded-proto']) || req.protocol || 'http';

  let hostname = rawHost;
  let port = '';
  if (rawHost.includes(':')) {
    const parts = rawHost.split(':');
    hostname = parts[0];
    port = parts[1];
  }

  const isLocalHost = !hostname || hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '0.0.0.0';

  if (isLocalHost) {
    hostname = lanIp;
    port = port || process.env.PORT || '4000';
  } else if (!port) {
    const isIp = /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname);
    if (isIp) {
      port = process.env.PORT || '4000';
    }
  }

  if (port === '80' || port === '443') {
    port = '';
  }

  const host = port ? `${hostname}:${port}` : hostname;
  return `${protocol}://${host}/mobile-capture.html?session=${sessionId}`;
}

// 1. Tạo phiên đồng bộ mới kèm mã QR
router.post('/create', async (req, res) => {
  try {
    cleanupOldSessions();
    const sessionId = 'SYNC-' + Date.now().toString(36).toUpperCase() + '-' + Math.floor(Math.random() * 899 + 100);

    syncSessions.set(sessionId, {
      id: sessionId,
      createdAt: Date.now(),
      shots: {}
    });

    const lanIp = getLanIp();
    const mobileUrl = resolveMobileUrl(req, sessionId, lanIp);

    const qrDataUrl = await QRCode.toDataURL(mobileUrl, {
      margin: 1,
      width: 260,
      color: { dark: '#042832', light: '#ffffff' }
    });

    res.json({
      success: true,
      sessionId,
      lanIp,
      mobileUrl,
      qrDataUrl
    });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi tạo phiên đồng bộ: ' + err.message });
  }
});

// 2. Kiểm tra trạng thái phiên (Polling từ Desktop)
router.get('/:id/status', (req, res) => {
  const sess = syncSessions.get(req.params.id);
  if (!sess) {
    return res.status(404).json({ error: 'Phiên đồng bộ không tồn tại hoặc đã hết hạn.' });
  }

  const uploadedAngles = Object.keys(sess.shots);
  res.json({
    success: true,
    sessionId: sess.id,
    count: uploadedAngles.length,
    angles: uploadedAngles
  });
});

// 3. Lấy toàn bộ ảnh đã chụp để Desktop nạp vào danh sách
router.get('/:id/photos', (req, res) => {
  const sess = syncSessions.get(req.params.id);
  if (!sess) {
    return res.status(404).json({ error: 'Phiên đồng bộ không tồn tại hoặc đã hết hạn.' });
  }

  res.json({
    success: true,
    sessionId: sess.id,
    shots: sess.shots
  });
});

// 4. Mobile tải ảnh lên theo từng góc chụp
router.post('/:id/upload', upload.single('photo'), (req, res) => {
  try {
    const sess = syncSessions.get(req.params.id);
    if (!sess) {
      return res.status(404).json({ error: 'Phiên đồng bộ không hợp lệ hoặc đã hết hạn.' });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'Thiếu file hình ảnh.' });
    }

    const angle = req.body.angle || req.query.angle;
    if (!angle) {
      return res.status(400).json({ error: 'Thiếu định danh góc chụp (angle).' });
    }

    const base64 = req.file.buffer.toString('base64');
    const mime = req.file.mimetype || 'image/jpeg';
    const dataUrl = `data:${mime};base64,${base64}`;

    sess.shots[angle] = {
      angle,
      mimeType: mime,
      width: Number(req.body.width) || 1920,
      height: Number(req.body.height) || 1080,
      dataUrl,
      uploadedAt: new Date().toISOString()
    };

    res.json({
      success: true,
      angle,
      totalReceived: Object.keys(sess.shots).length
    });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi tải ảnh từ điện thoại: ' + err.message });
  }
});

router.resolveMobileUrl = resolveMobileUrl;
module.exports = router;
