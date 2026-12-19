# Dataset YOLO Detection

Đặt ảnh theo từng sản phẩm dưới `images/` và file nhãn khung lỗi tương ứng dưới `labels/`:

```
images/<product_id>/<angle>.jpg
labels/<product_id>/<angle>.txt
```

Mỗi dòng trong file `.txt` theo định dạng `class_id x_center y_center width height`, tọa độ chuẩn hóa 0–1. Class ID: `0=scratch_small`, `1=scratch_large`, `2=dent`, `3=crack`, `4=peeling`. Ảnh không lỗi vẫn cần file nhãn rỗng.

Xem [../README.md](../README.md) để biết các ví dụ nhãn, cách train và chạy dịch vụ YOLOv8.
