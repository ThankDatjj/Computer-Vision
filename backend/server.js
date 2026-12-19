// server.js — điểm khởi động Backend Server/API
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const analyzeRoute = require('./routes/analyze');
const marketPricesRoute = require('./routes/marketPrices');
const buyRequestRoute = require('./routes/buyRequest');
const verifyRoute = require('./routes/verify');
const sessionRoute = require('./routes/session');
const autoValuationRoute = require('./routes/autoValuation');

const app = express();
app.set('trust proxy', true);
app.use(cors());
app.use(express.json());

const frontendPath = path.join(__dirname, '..', 'frontend');
app.use(express.static(frontendPath));

// Route chính theo sơ đồ: Frontend gửi 6 ảnh tới đây
app.use('/api/analyze', analyzeRoute);
app.use('/api/market-prices', marketPricesRoute);
app.use('/api/buy-request', buyRequestRoute);
app.use('/api/session', sessionRoute);
app.use('/api/auto-valuation', autoValuationRoute);
app.use('/', verifyRoute);

app.get('/', (req, res) => {
  res.sendFile(path.join(frontendPath, 'index.html'));
});

const os = require('os');

function getLanIp() {
  if (process.env.HOST_IP) return process.env.HOST_IP;
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    if (/^wi-fi$|^wlan$/i.test(name.trim())) {
      for (const iface of interfaces[name]) {
        if (iface.family === 'IPv4' && !iface.internal) return iface.address;
      }
    }
  }
  for (const name of Object.keys(interfaces)) {
    if (!/\*|radmin|vpn|virtual|loopback|docker|vethernet|hamachi/i.test(name)) {
      for (const iface of interfaces[name]) {
        if (iface.family === 'IPv4' && !iface.internal && !iface.address.startsWith('192.168.137.')) {
          return iface.address;
        }
      }
    }
  }
  return '127.0.0.1';
}

const PORT = process.env.PORT || 4000;
const HOST = process.env.HOST || '0.0.0.0';
const server = app.listen(PORT, HOST, () => {
  const lanIp = getLanIp();
  console.log(`\n======================================================`);
  console.log(`✅ UniMart CV backend đang chạy thành công:`);
  console.log(`   👉 Trình duyệt máy tính:  http://localhost:${PORT}`);
  console.log(`   👉 Kết nối từ điện thoại: http://${lanIp}:${PORT}`);
  console.log(`======================================================\n`);
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`❌ Cổng ${PORT} đang được tiến trình khác sử dụng. Hãy dừng server cũ rồi khởi động lại để nạp mã mới.`);
    process.exit(1);
  }

  console.error('❌ Không thể khởi động backend:', error.message);
  process.exit(1);
});
