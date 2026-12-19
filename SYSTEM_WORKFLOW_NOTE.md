# TÀI LIỆU KHÁI QUÁT: SƠ ĐỒ HOẠT ĐỘNG HỆ THỐNG UNIMART CV

> **Mục đích tài liệu**: Tài liệu ghi chú (Read-only Note) hệ thống hóa toàn bộ kiến trúc, luồng vận hành và các thuật toán cốt lõi của dự án UniMart CV. File này chỉ phục vụ mục đích theo dõi, báo cáo và tra cứu kỹ thuật, không can thiệp vào mã nguồn chạy của hệ thống.

---

## 1. SƠ ĐỒ KHÁI QUÁT RÚT GỌN (HIGH-LEVEL 4 TRỤ CỘT)

```mermaid
flowchart LR
    %% BƯỚC 1
    subgraph P1 ["BƯỚC 1: THU THẬP & TÁCH NỀN"]
        A["📸 <b>Multi-Angle Capture</b><br>Đồng bộ 6 góc ảnh"] --> B["🛡️ <b>Adaptive Isolation</b><br>Khử ngón tay, bàn, lót chuột"]
    end

    %% BƯỚC 2
    subgraph P2 ["BƯỚC 2: QUÉT LỖI KÉP"]
        B --> C["🎯 <b>Category Router</b><br>Profile Điện thoại / Bàn phím"]
        C --> D["🤖 <b>Dual-Engine AI</b><br>YOLOv8 + Spiderweb Crack"]
    end

    %% BƯỚC 3
    subgraph P3 ["BƯỚC 3: CHẤM ĐIỂM & KHÓA TRẦN"]
        D --> E["⚖️ <b>Angle Weighting</b><br>Mặt tiền 1.3x - Đáy 0.8x"]
        E --> F["🔒 <b>Ceiling Lock</b><br>Lỗi nặng khóa trần điểm"]
    end

    %% BƯỚC 4
    subgraph P4 ["BƯỚC 4: ĐỊNH GIÁ & THANH LÝ"]
        F --> G["🌐 <b>Hybrid Pricing</b><br>Chợ Tốt + Shopee + Đồ zin"]
        G --> H["💰 <b>3-Tier Liquidation</b><br>Thu ngay / Chợ P2P / Đợi giá"]
    end

    P1 ==> P2 ==> P3 ==> P4
```

---

## 2. BẢNG TỪ KHÓA MẠNH (CORE KEYWORDS & PHÂN TẦNG CÔNG NGHỆ)

| Trụ Cột | Từ Khóa Mạnh (Keywords) | Trách Nhiệm Kỹ Thuật |
| :--- | :--- | :--- |
| **1. Thu Thập & Tách Nền** | **`Multi-Angle Capture`**<br>**`Adaptive Isolation`**<br>`Otsu Polarity` • `Hand Mask` | • Thu nạp từ 2 đến 6 góc (`front, back, left, right, top, bottom`).<br>• Tự động xoay chuẩn theo cảm biến vật lý (EXIF transpose).<br>• Tách sản phẩm khỏi mặt bàn vân gỗ, ngón tay người cầm và lót chuột gaming. |
| **2. Quét Khuyết Tật Kép** | **`Category Router`**<br>**`Dual-Engine AI`**<br>`Spiderweb Crack` • `False-Positive Elimination` | • **YOLOv8 Deep Inference**: Nhận diện vết xước, cấn, móp, bong tróc.<br>• **Glass Crack Detector**: Bóc tách mạng nhện nứt kính (CLAHE + Top-Hat).<br>• **Hồ sơ danh mục riêng biệt**: Điện thoại nhạy cao (`conf >= 0.22`), Bàn phím siết chặt (`conf >= 0.65`, `max_area <= 3.5%`). |
| **3. Thẩm Định Ngoại Quan** | **`Angle Weighted Scoring`**<br>**`Critical Ceiling Lock`**<br>`Visual Impact Bias` | • Phạt nặng góc mặt trước (`1.3x`), giảm nhẹ mặt lưng/đáy (`0.8x`).<br>• **Khóa trần điểm số**: Dập tắt tình trạng trung bình bù trừ khi dính lỗi chí mạng (Nứt kính trước khóa cứng $\le 48\%$, tróc sơn nặng $\le 59\%$). |
| **4. Định Giá & Thanh Lý** | **`Hybrid Market Valuation`**<br>**`Financial Boundary Clamp`**<br>`3-Tier Liquidation` | • Khảo sát song song: Giá máy mới (Websosanh/Shopee) & Đồ cũ (Chợ Tốt).<br>• Bù trừ độ zin, bảo hành, hộp phụ kiện.<br>• **Khóa trần tài chính**: Không vượt quá 90% máy mới, không dưới 45% giá đồ cũ.<br>• Xuất 3 nấc thanh lý: **Thu mua ngay** (-15% đến -20%), **Bán P2P**, **Bán thong thả**. |

---

## 3. SƠ ĐỒ VẬN HÀNH TOÀN TRÌNH CHI TIẾT (END-TO-END PIPELINE)

```mermaid
flowchart TD
    %% KHỐI 1: THU THẬP & NHẬN DIỆN
    subgraph S1 ["1. MULTI-VIEW INGESTION (Thu Thập Đa Chiều)"]
        A["📸 6-Angle Capture<br><b>(Front, Back, Top, Bottom, Left, Right)</b>"] --> B["⚡ Sync Engine / Mobile Tunnel<br><b>(Cloudflare Tunnel / LAN WebSocket / QR)</b>"]
        B --> C["📦 Metadata Packet<br><b>(Tên máy, Danh mục, Hộp phụ kiện, Bảo hành, Cấu hình)</b>"]
    end

    %% KHỐI 2: THỊ GIÁC MÁY TÍNH & TIỀN XỬ LÝ
    subgraph S2 ["2. COMPUTER VISION CORE (YOLOv8 Service - Port 8001)"]
        C --> D["🎯 Category Profile Router<br><b>(Smartphone | Keyboard | Laptop | General)</b>"]
        
        D --> E["🛡️ Adaptive Foreground Isolation<br><b>(Otsu Polarity + Edge Density + Hand Mask)</b>"]
        E -->|Làm mờ lót chuột / Cạnh bàn / Ngón tay| F["🔍 Dual-Engine Inspection"]
        
        subgraph S2_Sub ["Dual-Engine Inspection Pipeline"]
            F --> F1["🤖 YOLOv8 Deep Inference<br><b>(Vết xước, Cấn móp, Tróc vỏ)</b>"]
            F --> F2["🔬 Glass Crack Detector<br><b>(CLAHE + Top-Hat + Spiderweb Cluster)</b>"]
        end
        
        F1 & F2 --> G["🚫 False-Positive Elimination<br><b>(Aspect Ratio | Border Margin | Max Box Area | Min Overlap)</b>"]
    end

    %% KHỐI 3: THẨM ĐỊNH & KHÓA TRẦN
    subgraph S3 ["3. ANGLE SCORING & CEILING LOCK (Thẩm Định & Khóa Trần)"]
        G --> H["⚖️ Angle Weighted Penalty<br><b>Front: 1.3x | Sides: 1.0x | Back/Bottom: 0.8x</b>"]
        H --> I{"🔒 Critical Ceiling Lock<br><b>(Gông Cứng Điểm Trần)</b>"}
        
        I -->|Nứt vỡ kính màn hình trước| I1["🔴 KHÓA TRẦN ≤ 48% (Cũ)"]
        I -->|Bong tróc nặng / Móp sâu| I2["🟠 KHÓA TRẦN ≤ 59% (Cũ)"]
        I -->|Cấn viền / Xước lớn / ≥3 lỗi| I3["🟡 KHÓA TRẦN ≤ 79% (Khá)"]
        I -->|Xước dăm mép viền/đáy| I4["🟢 KHÓA TRẦN ≤ 94% (Rất tốt)"]
        I -->|0 khuyết điểm| I5["💎 CHUẨN 98% (Như mới)"]
    end

    %% KHỐI 4: ĐỊNH GIÁ & TÀI CHÍNH
    subgraph S4 ["4. HYBRID MARKET VALUATION (Node.js Backend - Port 4000)"]
        I1 & I2 & I3 & I4 & I5 --> J["🌐 Parallel Market Crawlers"]
        
        J --> J1["🛒 Chợ Tốt: Giá Máy Cũ Giao Dịch Thực (Used Avg)"]
        J --> J2["🏬 Websosanh / Shopee: Mốc Máy Mới Bóc Hộp (New Avg)"]
        
        J1 & J2 --> K["⚙️ Dynamic Multi-Factor Engine<br><b>(Hộp + Phụ kiện + Thời gian dùng + Độ zin linh kiện)</b>"]
        
        K --> L["🏦 Financial Boundary Clamp"]
        L -->|Khóa Trần| L1["⛔ Max Cap ≤ 90% Giá Máy Mới (Trừ Phí Mở Seal)"]
        L -->|Khóa Sàn| L2["🛡️ Min Floor ≥ 45% Giá Đồ Cũ (Chống Ép Giá)"]
        
        L1 & L2 --> M["💰 3-Tier Liquidation Output"]
        M --> M1["⚡ Instant Cash (Thu mua ngay: -15% đến -20%)"]
        M --> M2["🤝 Fair Market (P2P / Đăng sàn tự bán)"]
        M --> M3["🚀 Optimistic (Bán thong thả cho khách sành)"]
    end

    %% KHỐI 5: LƯU TRỮ & CHỨNG NHẬN
    subgraph S5 ["5. CERTIFICATION & STORAGE"]
        M1 & M2 & M3 --> N["📜 Tamper-Proof Inspection Cert<br><b>(cert_id + Báo cáo khuyết tật từng góc)</b>"]
        N --> O[("🗄️ SQLite Database<br><b>Assessments & Buy Requests</b>")]
        N --> P["📱 PWA Client / Dashboard UI"]
    end
```

---

## 4. QUY TẮC TOÁN HỌC & ĐIỀU KIỆN BIÊN (MATHEMATICAL CONSTRAINTS)

### 4.1. Trọng Số Góc Chụp (Angle Weights)
$$\text{Weighted Area} = \sum_{i=1}^{n} \left( \text{AreaRatio}_i \times W_{angle\_i} \right)$$
$$\text{Weighted Count} = \sum_{i=1}^{n} W_{angle\_i}$$
- **Front:** $1.3$ (trọng tâm chú ý)
- **Top / Left / Right:** $1.0$ (tiêu chuẩn)
- **Back / Bottom:** $0.8$ (hao mòn kín)

### 4.2. Khóa Trần Tình Trạng (Condition Capping)
1. **Nứt kính mặt trước (`has_front_crack`):**
   $$\text{Score} = \max\left(20, \min\left(48, \text{round}(48 - \text{Weighted Area} \times 100)\right)\right)$$
2. **Hư hại nặng toàn thân (`severe`):**
   $$\text{Score} = \max\left(20, \min\left(59, \text{round}(59 - \text{Weighted Area} \times 100)\right)\right)$$
3. **Xước lớn / Cấn móp / $\ge 3$ lỗi:**
   $$\text{Score} = \max\left(60, \min\left(79, \text{round}(79 - \text{Weighted Count} \times 2 - \text{Weighted Area} \times 100)\right)\right)$$
4. **Xước dăm mép viền (1–2 vết):**
   $$\text{Score} = \max\left(80, \min\left(94, \text{round}(94 - \text{Weighted Area} \times 200)\right)\right)$$

### 4.3. Khóa Trần Tài Chính (Valuation Clamp)
$$\text{Estimated Price} = \min\left(\text{Calculated Price}, \text{New Average} \times 0.90\right)$$
$$\text{Estimated Price} = \max\left(\text{Estimated Price}, \text{Used Average} \times 0.45\right)$$

---

*Tài liệu tự động đồng bộ theo kiến trúc thực thi của mã nguồn dự án UniMart CV.*
