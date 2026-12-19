# UniMart CV — Hệ thống Quét Khuyết Điểm Ngoại Quan & Định Giá Tự Động

> **Dành cho thành viên mới & Tích hợp vào hệ thống lớn**: Tài liệu hướng dẫn thiết lập từ con số 0, khởi chạy đa chế độ và tài liệu API chi tiết để tích hợp mô-đun vào dự án chính.

---

## 1. Tổng quan Kiến trúc Hệ thống

Hệ thống thẩm định và định giá thiết bị công nghệ cũ đã qua sử dụng (Điện thoại, Bàn phím cơ, Laptop...) qua 3 khối liên kết chặt chẽ:

```
[Webcam Máy tính / Điện thoại]
              │ (Tải lên 2 đến 6 góc ảnh: front, back, left, right, top, bottom)
              ▼
    [Backend API Gateway] (Node.js/Express :4000)
              │
      ┌───────┴───────────────────────────────┐
      ▼                                       ▼
[Động cơ AI Computer Vision]       [Hệ thống Thẩm định & Định giá]
• Dịch vụ mặc định (:8001)         • Mốc giá mới 100%: Websosanh / Shopee
  (YOLOv8 + CLAHE + Lọc ngón tay)  • Mốc giao dịch cũ: Chợ Tốt C2C
• Hoặc KolektorSDD2 Engine (:8000)  • Thuật toán Hybrid + CSDL SQLite
  (YOLO + ONNX + RemBG tách nền)   • AI Reasoning (OpenAI Multimodal)
      │                                       │
      └───────────────────────┬───────────────┘
                              ▼
        [Kết quả hoàn chỉnh: Bounding Box lỗi + % Độ mới + Giá đề xuất + Mã kiểm định]
```

---

## 2. Yêu cầu Môi trường (Prerequisites)

Trước khi bắt đầu, máy tính cần cài sẵn:
1. **Node.js**: Phiên bản `>= 18.0.0` (Khuyên dùng LTS v20 hoặc v22). Kiểm tra bằng lệnh:
   ```bash
   node -v
   npm -v
   ```
2. **Python**: Phiên bản `3.10` đến `3.13` (Kèm `pip`). Kiểm tra bằng lệnh:
   ```bash
   python --version
   ```
3. **Trình duyệt**: Google Chrome, Microsoft Edge hoặc Brave (Hỗ trợ cấp quyền Webcam).

---

## 3. Cài đặt Dự án từ Con số 0 (Zero-to-Run Setup)

Mở terminal tại thư mục gốc của dự án (`E:\Computer Vision`):

### Bước 1: Khởi tạo Môi trường Python AI (YOLO)
```bash
# 1. Tạo môi trường ảo Python (nếu chưa có thư mục .venv)
python -m venv .venv

# 2. Kích hoạt môi trường ảo
# Trên Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# Hoặc trên Windows Command Prompt (CMD):
.\.venv\Scripts\activate.bat

# 3. Cài đặt các thư viện AI Computer Vision
pip install -r training/requirements-yolo.txt
```

### Bước 2: Cài đặt Backend Node.js
Mở một cửa sổ terminal khác tại thư mục gốc:
```bash
# 1. Chuyển vào thư mục backend
cd backend

# 2. Cài đặt các gói phụ thuộc
npm install

# 3. Tạo file cấu hình môi trường từ mẫu
# Trên Windows (PowerShell):
Copy-Item .env.example .env
# Hoặc trên CMD / Linux:
copy .env.example .env
```

> **Lưu ý về API Key OpenAI**: File `.env` có sẵn key mẫu để chạy thử nghiệm. Nếu không có kết nối Internet hoặc không có OpenAI API Key, hệ thống **vẫn hoạt động 100% bình thường** nhờ bộ máy định giá toán học Hybrid độc lập tích hợp sẵn.

---

## 4. Cách Khởi Chạy Chương Trình

Hệ thống hỗ trợ 2 cách khởi chạy tùy theo nhu cầu sử dụng:

### Cách 1: Khởi chạy Tự động 1-Click (Khuyên dùng cho Demo & Test nhanh)
Tại thư mục gốc dự án:
- **Nhấp đúp chuột vào file `start_share.bat`** (hoặc chạy lệnh `powershell .\start_share.ps1`).
- Script sẽ tự động:
  1. Khởi chạy ngầm Python YOLO Service trên cổng `8001`.
  2. Khởi chạy Node.js Backend Server trên cổng `4000`.
  3. Tự động kích hoạt đường hầm bảo mật HTTPS miễn phí (Cloudflare Tunnel) để bạn có thể **dùng điện thoại quét mã QR hoặc mở link HTTPS chụp ảnh trực tiếp**.
  4. Mở sẵn trình duyệt giao diện tại `http://localhost:4000`.

---

### Cách 2: Khởi chạy Thủ công (Dành cho Developer lập trình & Debug)

Cần mở **2 cửa sổ Terminal**:

#### Terminal 1 — Khởi động AI YOLO Service:
```bash
# Chạy từ thư mục gốc
.\.venv\Scripts\python.exe training/yolo_service.py
```
- Dịch vụ sẽ lắng nghe tại: `http://127.0.0.1:8001`.
- Kiểm tra trạng thái AI tại trình duyệt: `http://127.0.0.1:8001/health` (Trả về `{"status": "ok", "model_ready": true}`).

#### Terminal 2 — Khởi động Backend Web & Gateway:
```bash
cd backend
npm start
```
- Backend lắng nghe tại: `http://localhost:4000`.
- Mở trình duyệt web truy cập: **`http://localhost:4000`** để sử dụng toàn bộ tính năng.

---

## 5. Tùy chọn Kết nối Động cơ AI Khác Nhau

Dự án cung cấp 2 chế độ xử lý Computer Vision linh hoạt, cấu hình trong file `backend/.env`:

| Chế độ | Cấu hình trong `backend/.env` | Đặc điểm & Ưu thế |
| :--- | :--- | :--- |
| **Mặc định** | Để trống `YOLO_PREDICT_URL=` | Sử dụng `training/yolo_service.py` (Port 8001). Tích hợp sẵn bộ lọc ngón tay, thuật toán tăng tương phản **CLAHE** chuyên trị mặt kính điện thoại và tính điểm độ mới có trọng số góc. |
| **Nâng cao (KolektorSDD2)** | `YOLO_PREDICT_URL=http://127.0.0.1:8000/predict` | Kết nối sang microservice `E:\KolektorSDD2\main.py` (Port 8000). Chạy YOLO tăng tốc qua **ONNX Runtime**, tách phông nền RemBG U2Net và phân tích cấp độ pixel. |

---

## 6. Hướng dẫn Tích hợp vào Dự án Lớn (Integration Guide)

Để dự án lớn của bạn gọi dịch vụ thẩm định & định giá, chỉ cần gửi request HTTP POST đến Backend:

### API Endpoint: Thẩm định Tình trạng & Định giá
- **URL**: `http://localhost:4000/api/analyze`
- **Method**: `POST`
- **Content-Type**: `multipart/form-data`

### Danh sách Tham số (Form Data):
| Trường | Kiểu dữ liệu | Bắt buộc | Mô tả |
| :--- | :--- | :---: | :--- |
| `name` | String | **Có** | Tên sản phẩm (VD: `Điện thoại iPhone 13 128GB`, `Bàn phím cơ AULA F75`) |
| `category` | String | **Có** | Danh mục (`Điện thoại`, `Bàn phím cơ`, `Laptop`, `Tai nghe`...) |
| `front` | File (Ảnh) | **Có** | Ảnh mặt trước (Màn hình / Layout phím chính) |
| `back` | File (Ảnh) | **Có** | Ảnh mặt lưng / Tem đáy |
| `left`, `right`, `top`, `bottom` | File (Ảnh) | Không | Các góc cạnh còn lại để tính điểm tối đa |
| `originalPrice` | Number | Không | Giá mua ban đầu của người dùng (VNĐ) |
| `monthsUsed` | Number | Không | Thời gian đã sử dụng (tháng) |
| `accessories` | String | Không | `fullbox` (đầy đủ hộp/phụ kiện), `only_device` (chỉ máy trần) |
| `warranty` | String | Không | `over_6m` (> 6 tháng), `under_6m` (< 6 tháng), `expired` (hết hạn) |
| `specs` | String (JSON) | Không | JSON thông số: `{"storage":"128GB", "batteryHealth":"good"}` |

### Mẫu Response JSON trả về:
```json
{
  "certId": "UM-KBD-8A2F",
  "productName": "Điện thoại iPhone 13 128GB",
  "category": "Điện thoại",
  "condition": {
    "overall_condition_percent": 94,
    "condition_label": "Rất tốt",
    "defect_count": 2,
    "total_defect_area_percent": 0.12,
    "detections_by_angle": {
      "front": {
        "count": 1,
        "defects": [
          { "class": "scratch_small", "label": "Vết xước", "confidence": 0.88, "bbox": [120, 240, 122, 290] }
        ]
      }
    }
  },
  "pricing": {
    "suggestedPrice": 10500000,
    "priceRange": { "min": 9800000, "max": 11200000 },
    "basis": "Định giá dựa trên mốc máy cũ Chợ Tốt (11tr) trừ 5% do có vết xước dăm nhẹ trên màn hình.",
    "marketReferences": {
      "brandNewAnchor": 13900000,
      "usedBenchmark": 11000000
    }
  }
}
```

### Đoạn mã gọi API mẫu bằng JavaScript (Node.js / React / Vue):
```javascript
const formData = new FormData();
formData.append('name', 'Điện thoại iPhone 13 128GB');
formData.append('category', 'Điện thoại');
formData.append('front', frontImageFile); // File object hoặc Blob
formData.append('back', backImageFile);
formData.append('specs', JSON.stringify({ storage: '128GB', batteryHealth: 'good' }));

const response = await fetch('http://localhost:4000/api/analyze', {
  method: 'POST',
  body: formData
});

const result = await response.json();
console.log('Phần trăm độ mới:', result.condition.overall_condition_percent);
console.log('Giá đề xuất:', result.pricing.suggestedPrice);
```

---

## 7. Lệnh Kiểm thử Hệ thống (Automated Tests)

Trước khi bàn giao hoặc đưa lên Production, hãy chạy bộ test tự động để đảm bảo toàn bộ hệ thống hoạt động ổn định:

1. **Kiểm thử Backend Gateway & Định giá (Node.js)**:
   ```bash
   cd backend
   npm test
   # Kết quả chuẩn: 30/30 tests pass
   ```

2. **Kiểm thử Trí tuệ Nhân tạo & Thuật toán CV (Python)**:
   ```bash
   # Chạy từ thư mục gốc:
   .\.venv\Scripts\python.exe -m pytest training/
   # Kết quả chuẩn: 10/10 tests pass
   ```

---

## 8. Xử lý Sự cố Thường Gặp (Troubleshooting)

- **Lỗi `EADDRINUSE: address already in use :::4000`**:
  - Cổng 4000 đang bị chiếm bởi phiên chạy trước.
  - Xử lý trên Windows PowerShell:
    ```powershell
    Get-Process -Id (Get-NetTCPConnection -LocalPort 4000).OwningProcess | Stop-Process -Force
    ```
- **Lỗi `Không kết nối được dịch vụ YOLOv8 tại http://127.0.0.1:8001`**:
  - Kiểm tra xem Terminal 1 chạy `python training/yolo_service.py` đã bật chưa.
- **Trình duyệt báo lỗi không mở được Webcam**:
  - Đảm bảo bạn đang truy cập qua `http://localhost:4000` hoặc địa chỉ HTTPS an toàn từ Cloudflare Tunnel. Trình duyệt bảo mật sẽ chặn Webcam nếu dùng IP mạng nội bộ không có HTTPS.
