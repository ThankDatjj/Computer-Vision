// db/priceDatabase.js — [Cơ Sở Dữ Liệu Giá]
// Lưu giá nền (min-max) của từng danh mục sản phẩm, dùng SQLite (file, không cần cài server DB).

const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

const db = new sqlite3.Database(path.join(__dirname, 'prices.db'));

const SEED = [
  ['Bàn phím cơ',              400000,    3500000],
  ['Sách / Giáo trình',        50000,     300000],
  ['Laptop',                   3000000,   25000000],
  ['Điện thoại',                2000000,   20000000],
  ['Thiết bị điện tử khác',     200000,    5000000],
  ['Quần áo / Phụ kiện',        30000,     500000],
  ['Xe đạp / Xe máy',           500000,    15000000],
  ['Đồ gia dụng',               100000,    3000000],
  ['Dụng cụ học tập',           20000,     300000]
];

const SEED_MARKET_PRODUCTS = [
  // Dữ liệu tham chiếu AULA F75
  {
    source: 'shopee',
    name: 'Bàn phím cơ AULA F75 3 Mode Không Dây Bluetooth / 2.4G / Type-C Mạch Xuôi Gasket Mount Hotswap',
    price: 890000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-aula01',
    productUrl: 'https://shopee.vn/product/aula-f75-3-mode-gasket-mount',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'shopee',
    name: 'Bàn phím cơ không dây AULA F75 Switch Reaper / Greywood V3 / Ice Cyan Led RGB',
    price: 950000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-aula02',
    productUrl: 'https://shopee.vn/product/aula-f75-reaper-greywood-v3',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'shopee',
    name: 'Bàn phím cơ AULA F75 bản Side Printed Khắc Cạnh Xuyên Led Pin 4000mAh',
    price: 1050000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-aula03',
    productUrl: 'https://shopee.vn/product/aula-f75-side-printed-rgb',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'shopee',
    name: 'Bàn phím cơ AULA F75 núm xoay kim loại đa phương tiện Hotswap 5 pin',
    price: 820000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-aula04',
    productUrl: 'https://shopee.vn/product/aula-f75-num-xoay-hotswap',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'shopee',
    name: 'Bàn phím cơ gaming AULA F75 Full Phím PBT Double-Shot 75% Layout',
    price: 790000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-aula05',
    productUrl: 'https://shopee.vn/product/aula-f75-pbt-doubleshot',
    fetchedAt: new Date().toISOString()
  },

  // Dữ liệu tham chiếu LEOBOG HI75C PRO
  {
    source: 'shopee',
    name: 'Bàn phím cơ nhôm CNC LEOBOG HI75C Pro 3 Mode Không Dây RGB Hotswap Mạch Xuôi',
    price: 1390000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-leobog01',
    productUrl: 'https://shopee.vn/product/leobog-hi75c-pro-3mode-nhom-cnc',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'shopee',
    name: 'Bàn phím cơ LEOBOG HI75C Pro Switch Greywood V4 / Space Gold Hotswap 75%',
    price: 1450000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-leobog02',
    productUrl: 'https://shopee.vn/product/leobog-hi75c-pro-switch-greywood-v4',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'shopee',
    name: 'Kit bàn phím cơ nhôm LEOBOG Hi75 Pro có núm xoay âm lượng RGB Gasket',
    price: 1190000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-leobog03',
    productUrl: 'https://shopee.vn/product/kit-ban-phim-co-nhom-leobog-hi75-pro',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'shopee',
    name: 'Bàn phím cơ Full Nhôm LEOBOG HI75C Pro Anodized Switch Linear',
    price: 1520000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-leobog04',
    productUrl: 'https://shopee.vn/product/ban-phim-co-leobog-hi75c-pro-anodized',
    fetchedAt: new Date().toISOString()
  },

  // Dữ liệu tham chiếu Royal Kludge RK R75
  {
    source: 'shopee',
    name: 'Bàn phím cơ RK R75 Gasket Mount Hotswap RGB Núm Xoay Đa Năng 75% Layout',
    price: 820000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-rkr75_01',
    productUrl: 'https://shopee.vn/product/rk-r75-gasket-mount-hotswap',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'shopee',
    name: 'Bàn phím cơ không dây RK R75 3 Mode Bluetooth 5.0 Type-C 2.4Ghz Mạch Xuôi',
    price: 990000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-rkr75_02',
    productUrl: 'https://shopee.vn/product/rk-r75-3mode-khong-day-mach-xuoi',
    fetchedAt: new Date().toISOString()
  },

  // Dữ liệu tham chiếu VGN V87
  {
    source: 'shopee',
    name: 'Bàn phím cơ VGN V87 Pro 3 Mode Không Dây Switch Ania Led RGB Pin 8000mAh',
    price: 1190000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-vgn87_01',
    productUrl: 'https://shopee.vn/product/vgn-v87-pro-3mode-switch-ania',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'shopee',
    name: 'Bàn phím cơ gaming VGN V87 Layout 87 phím TKL Hotswap Gasket Mount',
    price: 1050000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-vgn87_02',
    productUrl: 'https://shopee.vn/product/vgn-v87-tkl-gasket-mount',
    fetchedAt: new Date().toISOString()
  },

  // Dữ liệu tham chiếu FL-Esports OG87
  {
    source: 'shopee',
    name: 'Bàn phím cơ FL-Esports OG87 Retro 3 Mode Switch Kailh Box Ice Mint RGB',
    price: 1980000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-flog87_01',
    productUrl: 'https://shopee.vn/product/fl-esports-og87-retro-3mode',
    fetchedAt: new Date().toISOString()
  },

  // Dữ liệu tham chiếu Keychron K2
  {
    source: 'shopee',
    name: 'Bàn phím cơ Keychron K2 Pro QMK/VIA Không Dây Bluetooth Nhôm RGB Hot-swap',
    price: 2150000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-keychronk2_01',
    productUrl: 'https://shopee.vn/product/keychron-k2-pro-bluetooth-qmk-via',
    fetchedAt: new Date().toISOString()
  },

  // Dữ liệu tham chiếu MonsGeek M1
  {
    source: 'shopee',
    name: 'Kit bàn phím cơ nhôm CNC MonsGeek M1 V3 QMK VIA Gasket Mount Hotswap',
    price: 1890000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-monsgeek01',
    productUrl: 'https://shopee.vn/product/monsgeek-m1-v3-qmk-via-nhom-cnc',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'shopee',
    name: 'Bàn phím cơ MonsGeek M1W V3 Không Dây 3 Mode Mạch Xuôi RGB Gasket Mount',
    price: 2150000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-monsgeek02',
    productUrl: 'https://shopee.vn/product/ban-phim-co-monsgeek-m1w-v3-3mode',
    fetchedAt: new Date().toISOString()
  },

  // Dữ liệu tham chiếu Laptop Dell XPS 13
  {
    source: 'shopee',
    name: 'Laptop Dell XPS 13 9305 Intel Core i5 1135G7 RAM 8GB SSD 256GB 13.3 inch FHD+',
    price: 13900000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-dellxps01',
    productUrl: 'https://shopee.vn/product/laptop-dell-xps-13-9305-i5-8gb-256gb',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'shopee',
    name: 'Laptop Dell XPS 13 9310 Core i7 1165G7 RAM 16GB SSD 512GB Màn Cảm Ứng 4K UHD',
    price: 18500000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-dellxps02',
    productUrl: 'https://shopee.vn/product/laptop-dell-xps-13-9310-i7-16gb-512gb',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'shopee',
    name: 'Laptop mỏng nhẹ Dell XPS 13 9315 i5 1230U RAM 16GB SSD 512GB 13.4 inch FHD+ IPS',
    price: 17200000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-dellxps03',
    productUrl: 'https://shopee.vn/product/laptop-dell-xps-13-9315-i5-16gb-512gb',
    fetchedAt: new Date().toISOString()
  },

  // Dữ liệu tham chiếu Laptop ThinkPad
  {
    source: 'shopee',
    name: 'Laptop Lenovo ThinkPad T14 Gen 2 Core i5 1135G7 RAM 16GB SSD 512GB 14 inch FHD',
    price: 11500000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-thinkpad01',
    productUrl: 'https://shopee.vn/product/laptop-lenovo-thinkpad-t14-gen-2-i5',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'shopee',
    name: 'Laptop Lenovo ThinkPad T14s Gen 3 Ryzen 7 Pro 6850U RAM 16GB SSD 512GB',
    price: 15800000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-thinkpad02',
    productUrl: 'https://shopee.vn/product/laptop-lenovo-thinkpad-t14s-gen-3-ryzen7',
    fetchedAt: new Date().toISOString()
  },

  // Dữ liệu tham chiếu iPhone 13 128GB
  {
    source: 'shopee',
    name: 'Điện thoại Apple iPhone 13 128GB Chính Hãng VN/A Pin Trâu Camera Kép',
    price: 12490000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-ip13_01',
    productUrl: 'https://shopee.vn/product/dien-thoai-apple-iphone-13-128gb-vna',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'shopee',
    name: 'Apple iPhone 13 128GB Quốc Tế 99% Nguyên Bản Đầy Đủ Phụ Kiện Hộp',
    price: 10890000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-ip13_02',
    productUrl: 'https://shopee.vn/product/apple-iphone-13-128gb-quoc-te-likenew',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'shopee',
    name: 'Điện thoại iPhone 13 128GB Bản LL/A Ngoại Hình Keng Pin 90+ Zin All',
    price: 10500000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-ip13_03',
    productUrl: 'https://shopee.vn/product/dien-thoai-iphone-13-128gb-lla-zin',
    fetchedAt: new Date().toISOString()
  },

  // Dữ liệu tham chiếu Samsung Galaxy
  {
    source: 'shopee',
    name: 'Điện thoại Samsung Galaxy S22 5G 128GB Snapdragon 8 Gen 1 Màn Dynamic AMOLED 2X',
    price: 8490000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-samsungs22_01',
    productUrl: 'https://shopee.vn/product/dien-thoai-samsung-galaxy-s22-5g-128gb',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'shopee',
    name: 'Samsung Galaxy S21 FE 5G 128GB Chính Hãng Camera Đỉnh Cao Pin 4500mAh',
    price: 6790000,
    imageUrl: 'https://down-vn.img.susercontent.com/file/vn-11134207-7r98o-samsungs21fe_01',
    productUrl: 'https://shopee.vn/product/samsung-galaxy-s21-fe-5g-128gb',
    fetchedAt: new Date().toISOString()
  },

  // === Dữ liệu hạt giống CHỢ TỐT (Hàng 2nd hand / đã qua sử dụng) ===
  {
    source: 'chotot',
    name: 'Bàn phím cơ AULA F75 Trắng Switch Reaper 99%',
    price: 630000,
    imageUrl: 'https://cdn.chotot.com/preset:listing/plain/aula_f75_white.jpg',
    productUrl: 'https://www.chotot.com/mua-ban-ban-phim-aula-f75-01.htm',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'chotot',
    name: 'Bàn phím AULA F75 New 98% fullbox đầy đủ phụ kiện',
    price: 600000,
    imageUrl: 'https://cdn.chotot.com/preset:listing/plain/aula_f75_blue.jpg',
    productUrl: 'https://www.chotot.com/mua-ban-ban-phim-aula-f75-02.htm',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'chotot',
    name: 'Bàn phím cơ LEOBOG HI75 Pro Đen Hotswap dùng lướt',
    price: 1250000,
    imageUrl: 'https://cdn.chotot.com/preset:listing/plain/leobog_hi75_black.jpg',
    productUrl: 'https://www.chotot.com/mua-ban-leobog-hi75c-pro-01.htm',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'chotot',
    name: 'Bàn phím nhôm LEOBOG HI75C Pro Fullbox như mới',
    price: 1300000,
    imageUrl: 'https://cdn.chotot.com/preset:listing/plain/leobog_hi75_silver.jpg',
    productUrl: 'https://www.chotot.com/mua-ban-leobog-hi75c-pro-02.htm',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'chotot',
    name: 'Apple iPhone 13 128GB VN/A Zin Ốc Pin 87% Đẹp 98%',
    price: 10500000,
    imageUrl: 'https://cdn.chotot.com/preset:listing/plain/iphone13_used.jpg',
    productUrl: 'https://www.chotot.com/mua-ban-iphone-13-128gb-used-01.htm',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'chotot',
    name: 'Laptop Dell XPS 13 9300 i7 16GB 512GB Màn 4K Cũ Đẹp',
    price: 13800000,
    imageUrl: 'https://cdn.chotot.com/preset:listing/plain/dell_xps13_used.jpg',
    productUrl: 'https://www.chotot.com/mua-ban-dell-xps-13-used-01.htm',
    fetchedAt: new Date().toISOString()
  },

  // === Dữ liệu hạt giống WEBSOSANH (Mốc giá MỚI 100% thị trường) ===
  {
    source: 'websosanh',
    name: 'Bàn phím cơ không dây AULA F75 3 Mode Chính Hãng Mới 100%',
    price: 890000,
    imageUrl: 'https://img.websosanh.vn/v2/users/root_store/images/aula-f75.jpg',
    productUrl: 'https://websosanh.vn/ban-phim-co-aula-f75/direct.htm',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'websosanh',
    name: 'Bàn phím cơ AULA F75 Mạch Xuôi Gasket Mount New Seal',
    price: 920000,
    imageUrl: 'https://img.websosanh.vn/v2/users/root_store/images/aula-f75-new.jpg',
    productUrl: 'https://websosanh.vn/ban-phim-co-aula-f75-new/direct.htm',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'websosanh',
    name: 'Bàn phím cơ nhôm LEOBOG HI75C Pro Mới 100% Fullbox',
    price: 1490000,
    imageUrl: 'https://img.websosanh.vn/v2/users/root_store/images/leobog-hi75c.jpg',
    productUrl: 'https://websosanh.vn/ban-phim-leobog-hi75c-pro/direct.htm',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'websosanh',
    name: 'Điện thoại Apple iPhone 13 128GB Chính Hãng VN/A Mới',
    price: 13490000,
    imageUrl: 'https://img.websosanh.vn/v2/users/root_store/images/iphone-13-128gb.jpg',
    productUrl: 'https://websosanh.vn/apple-iphone-13-128gb/direct.htm',
    fetchedAt: new Date().toISOString()
  },
  {
    source: 'websosanh',
    name: 'Laptop Dell XPS 13 9315 Core i5 8GB 512GB Mới Chính Hãng',
    price: 19990000,
    imageUrl: 'https://img.websosanh.vn/v2/users/root_store/images/dell-xps-13.jpg',
    productUrl: 'https://websosanh.vn/laptop-dell-xps-13/direct.htm',
    fetchedAt: new Date().toISOString()
  }
];

function seedManualCsvData(stmt) {
  const csvPath = path.join(__dirname, '..', 'data', 'manual_market_prices.csv');
  if (!fs.existsSync(csvPath)) return;

  try {
    const raw = fs.readFileSync(csvPath, 'utf8');
    const lines = raw.split(/\r?\n/).filter(line => line.trim().length > 0);
    if (lines.length <= 1) return;

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',');
      if (cols.length >= 6) {
        const name = cols[0]?.trim();
        const price = Number(cols[5]?.trim());
        const source = cols[7]?.trim() || 'manual';
        const sourceUrl = cols[8]?.trim() || `manual://${encodeURIComponent(name || 'product')}-${i}`;
        if (name && Number.isFinite(price) && price >= 1000) {
          stmt.run(source, name, price, null, sourceUrl, new Date().toISOString());
        }
      }
    }
  } catch (err) {
    console.warn('[priceDatabase] Không đọc được manual_market_prices.csv:', err.message);
  }
}

db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS base_prices (
    category TEXT PRIMARY KEY,
    min_price REAL NOT NULL,
    max_price REAL NOT NULL
  )`);

  const stmt = db.prepare(
    `INSERT INTO base_prices (category, min_price, max_price) VALUES (?,?,?)
     ON CONFLICT(category) DO UPDATE SET min_price=excluded.min_price, max_price=excluded.max_price`
  );
  SEED.forEach(row => stmt.run(row));
  stmt.finalize();

  db.run(`CREATE TABLE IF NOT EXISTS market_products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL,
    name TEXT NOT NULL,
    price REAL NOT NULL,
    image_url TEXT,
    product_url TEXT NOT NULL,
    fetched_at TEXT NOT NULL,
    UNIQUE(source, product_url)
  )`);

  const marketStmt = db.prepare(`INSERT INTO market_products
    (source, name, price, image_url, product_url, fetched_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(source, product_url) DO UPDATE SET
    name=excluded.name, price=excluded.price, image_url=excluded.image_url, fetched_at=excluded.fetched_at`);

  SEED_MARKET_PRODUCTS.forEach(p => marketStmt.run(
    p.source, p.name, p.price, p.imageUrl, p.productUrl, p.fetchedAt
  ));
  seedManualCsvData(marketStmt);
  marketStmt.finalize();

  db.run(`CREATE TABLE IF NOT EXISTS assessments (
    cert_id TEXT PRIMARY KEY,
    product_name TEXT NOT NULL,
    category TEXT NOT NULL,
    condition_percent REAL NOT NULL,
    condition_label TEXT,
    defect_count INTEGER DEFAULT 0,
    suggested_price REAL,
    p2p_price REAL,
    instant_buy_price REAL,
    defects_json TEXT,
    raw_result_json TEXT,
    created_at TEXT NOT NULL
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS buy_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cert_id TEXT,
    customer_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    address TEXT NOT NULL,
    product_name TEXT,
    instant_buy_price REAL NOT NULL,
    status TEXT DEFAULT 'pending',
    note TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY(cert_id) REFERENCES assessments(cert_id)
  )`);
});

/** Trả về {min, max} giá nền theo danh mục, hoặc null nếu chưa có trong DB */
function getBasePriceRange(category) {
  return new Promise((resolve, reject) => {
    db.get(
      `SELECT min_price as min, max_price as max FROM base_prices WHERE category = ?`,
      [category],
      (err, row) => (err ? reject(err) : resolve(row || null))
    );
  });
}

/** Thêm/cập nhật giá nền cho một danh mục — dùng khi bạn muốn nạp thêm dữ liệu giá thật */
function upsertBasePrice(category, min, max) {
  return new Promise((resolve, reject) => {
    db.run(
      `INSERT INTO base_prices (category, min_price, max_price) VALUES (?,?,?)
       ON CONFLICT(category) DO UPDATE SET min_price=excluded.min_price, max_price=excluded.max_price`,
      [category, min, max],
      err => (err ? reject(err) : resolve())
    );
  });
}

function saveMarketProducts(products) {
  return new Promise((resolve, reject) => {
    db.serialize(() => {
      const stmt = db.prepare(`INSERT INTO market_products
        (source, name, price, image_url, product_url, fetched_at) VALUES (?,?,?,?,?,?)
        ON CONFLICT(source, product_url) DO UPDATE SET
        name=excluded.name, price=excluded.price, image_url=excluded.image_url, fetched_at=excluded.fetched_at`);
      products.forEach(product => stmt.run(
        product.source, product.name, product.price, product.imageUrl,
        product.productUrl, product.fetchedAt
      ));
      stmt.finalize(err => err ? reject(err) : resolve());
    });
  });
}

function findFreshMarketProducts(query, source, since) {
  return new Promise((resolve, reject) => {
    db.all(`SELECT source, name, price, image_url as imageUrl,
      product_url as productUrl, fetched_at as fetchedAt
      FROM market_products
      WHERE source = ? AND fetched_at >= ? AND price >= 1000
      ORDER BY fetched_at DESC LIMIT 50`,
    [source, new Date(since).toISOString()],
    (err, rows) => (err ? reject(err) : resolve(rows || [])));
  });
}

function findAllMarketProducts(source = 'shopee') {
  return new Promise((resolve, reject) => {
    db.all(`SELECT source, name, price, image_url as imageUrl,
      product_url as productUrl, fetched_at as fetchedAt
      FROM market_products
      WHERE source = ? AND price >= 1000
      ORDER BY fetched_at DESC LIMIT 100`,
    [source],
    (err, rows) => (err ? reject(err) : resolve(rows || [])));
  });
}

function saveAssessment(assessment) {
  return new Promise((resolve, reject) => {
    const query = `INSERT INTO assessments (
      cert_id, product_name, category, condition_percent, condition_label,
      defect_count, suggested_price, p2p_price, instant_buy_price,
      defects_json, raw_result_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(cert_id) DO UPDATE SET
      product_name=excluded.product_name,
      condition_percent=excluded.condition_percent,
      condition_label=excluded.condition_label,
      suggested_price=excluded.suggested_price,
      p2p_price=excluded.p2p_price,
      instant_buy_price=excluded.instant_buy_price,
      defects_json=excluded.defects_json,
      raw_result_json=excluded.raw_result_json`;

    db.run(
      query,
      [
        assessment.certId,
        assessment.productName,
        assessment.category,
        assessment.conditionPercent,
        assessment.conditionLabel,
        assessment.defectCount ?? 0,
        assessment.suggestedPrice ?? null,
        assessment.p2pPrice ?? null,
        assessment.instantBuyPrice ?? null,
        assessment.defectsJson ?? '[]',
        assessment.rawResultJson ?? '{}',
        assessment.createdAt || new Date().toISOString()
      ],
      function (err) {
        if (err) return reject(err);
        resolve({ certId: assessment.certId });
      }
    );
  });
}

function getAssessmentByCertId(certId) {
  return new Promise((resolve, reject) => {
    db.get(
      `SELECT * FROM assessments WHERE cert_id = ?`,
      [certId],
      (err, row) => (err ? reject(err) : resolve(row || null))
    );
  });
}

function createBuyRequest(request) {
  return new Promise((resolve, reject) => {
    const query = `INSERT INTO buy_requests (
      cert_id, customer_name, phone, address, product_name,
      instant_buy_price, status, note, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;

    db.run(
      query,
      [
        request.certId || null,
        request.customerName,
        request.phone,
        request.address,
        request.productName || null,
        request.instantBuyPrice,
        request.status || 'pending',
        request.note || null,
        request.createdAt || new Date().toISOString()
      ],
      function (err) {
        if (err) return reject(err);
        resolve({ id: this.lastID, ...request });
      }
    );
  });
}

function getBuyRequests(limit = 50) {
  return new Promise((resolve, reject) => {
    db.all(
      `SELECT * FROM buy_requests ORDER BY created_at DESC LIMIT ?`,
      [limit],
      (err, rows) => (err ? reject(err) : resolve(rows || []))
    );
  });
}

module.exports = {
  db,
  getBasePriceRange,
  upsertBasePrice,
  saveMarketProducts,
  findFreshMarketProducts,
  findAllMarketProducts,
  saveAssessment,
  getAssessmentByCertId,
  createBuyRequest,
  getBuyRequests
};
