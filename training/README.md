# YOLOv8 phát hiện khung lỗi sản phẩm

Mô hình dùng YOLOv8 object detection để khoanh vùng và phân loại khuyết điểm trên từng ảnh. Khi người dùng gửi đủ sáu góc, dịch vụ tổng hợp số khung lỗi, loại lỗi và phần trăm diện tích khung so với ảnh để tính tình trạng. AI định giá không thay đổi.

## Chuẩn bị dữ liệu

Dùng ảnh sản phẩm cùng file nhãn YOLO detection, theo cấu trúc:

```
training/dataset/
  images/
    laptop_a/
      front.jpg
      back.jpg
    laptop_b/
      front.jpg
  labels/
    laptop_a/
      front.txt
      back.txt
    laptop_b/
      front.txt
```

Giữ ảnh của cùng một sản phẩm trong cùng thư mục con để các góc của sản phẩm không bị chia chéo giữa train và validation. File nhãn phải có cùng đường dẫn tương đối và tên với ảnh, chỉ đổi phần mở rộng sang `.txt`. Ảnh không có lỗi vẫn cần file `.txt` rỗng.

Mỗi dòng nhãn là một khung theo định dạng YOLO, các tọa độ được chuẩn hóa từ 0 đến 1:

```
<class_id> <x_center> <y_center> <width> <height>
```

Class ID phải theo đúng thứ tự:

| ID | Nhãn | Gợi ý gán nhãn |
|---:|---|---|
| 0 | `scratch_small` | Xước nhỏ, mảnh |
| 1 | `scratch_large` | Xước dài/rộng, nhìn rõ |
| 2 | `dent` | Cấn hoặc móp |
| 3 | `crack` | Nứt hoặc vỡ |
| 4 | `peeling` | Bong tróc bề mặt |

Ví dụ một ảnh có một vết xước nhỏ và một vết móp:

```
0 0.42 0.58 0.12 0.03
2 0.71 0.66 0.10 0.08
```

Có thể dùng công cụ gán nhãn hỗ trợ export YOLO Detection như Label Studio hoặc CVAT. Hãy khoanh sát vùng lỗi, nhất quán giữa ảnh và không gán nhãn vết phản sáng/bụi là lỗi. Nên có ảnh sạch với nhãn rỗng để giảm false positive. Dataset càng đa dạng góc chụp, ánh sáng, chất liệu và mức hư hỏng thì model càng hữu ích.

## Quy tắc tính tình trạng

Các ngưỡng ban đầu trong `defect_scoring.py`:

- Không có khung lỗi: 98% (Like New).
- 1–2 vết `scratch_small`, mỗi khung tối đa 0,5% diện tích ảnh và chỉ ở mặt đáy/cạnh trái/phải: 80–94% (Good).
- Có vết móp, xước lớn, từ 3 khung lỗi trở lên, hoặc tổng diện tích khung lỗi từ 2,5%: 60–79% (Fair).
- Có vết nứt/bong tróc từ 2% diện tích ảnh, hoặc bất kỳ khung lỗi nào từ 15% diện tích ảnh: dưới 60% (Worn).

Ngưỡng diện tích là heuristic khởi đầu, không phải thuộc tính YOLO tự biết. Cần kiểm tra trên bộ ảnh validation có tình trạng được người đánh giá xác nhận rồi điều chỉnh các ngưỡng cho phù hợp. Model cũng chỉ dự đoán được loại lỗi mà nó đã được gán nhãn/train.

## Train

Từ thư mục gốc dự án:

```
.venv\\Scripts\\python.exe -m pip install -r training/requirements-yolo.txt
.venv\\Scripts\\python.exe training/train.py --data_dir training/dataset --epochs 100
```

Trọng số được lưu mặc định tại `training/runs/detect/condition/weights/best.pt`. Có thể chọn vị trí khác với `--out`. Cần ít nhất hai nhóm sản phẩm để chia train/validation; để đo chất lượng đáng tin cậy cần nhiều sản phẩm đã gán nhãn cho mỗi loại lỗi và cả ảnh sạch.

## Chạy dịch vụ

Chạy trong một terminal từ thư mục gốc, sau khi đã train model:

```
.venv\\Scripts\\python.exe training/yolo_service.py
```

Dịch vụ YOLO mặc định chạy tại `http://127.0.0.1:8001`; backend Node gọi endpoint này. Có thể đổi bằng `YOLO_SERVICE_URL`, `YOLO_MODEL_PATH`, hoặc ngưỡng confidence `YOLO_CONFIDENCE_THRESHOLD` (mặc định `0.25`). Trọng số phải là model detection được train với năm class phía trên, không dùng trọng số classification cũ.
