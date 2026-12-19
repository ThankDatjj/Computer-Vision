"""Train a YOLOv8 detector for visible defects on used products."""

import argparse
import random
import shutil
import tempfile
from pathlib import Path

from ultralytics import YOLO


IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}
CLASS_NAMES = ("scratch_small", "scratch_large", "dent", "crack", "peeling")


def collect_images(data_dir: Path) -> list[Path]:
    images_dir = data_dir / "images"
    if not images_dir.is_dir():
        raise ValueError(f"Không tìm thấy thư mục ảnh: {images_dir}")
    return sorted(
        path for path in images_dir.rglob("*")
        if path.is_file() and path.suffix.lower() in IMAGE_EXTENSIONS
    )


def prepare_dataset(data_dir: Path, output_dir: Path, validation_fraction: float = 0.2) -> None:
    """Split labeled images into the directory structure expected by Ultralytics."""
    images = collect_images(data_dir)
    product_groups = {}
    for image in images:
        relative_path = image.relative_to(data_dir / "images")
        product_id = relative_path.parts[0] if len(relative_path.parts) > 1 else image.stem
        product_groups.setdefault(product_id, []).append(image)
    if len(product_groups) < 2:
        raise ValueError("Cần ảnh từ ít nhất 2 sản phẩm để chia train và validation không bị trùng sản phẩm.")

    randomizer = random.Random(42)
    product_ids = list(product_groups)
    randomizer.shuffle(product_ids)
    validation_count = min(len(product_ids) - 1, max(1, round(len(product_ids) * validation_fraction)))
    validation_products = set(product_ids[:validation_count])

    for product_id, product_images in product_groups.items():
        split = "val" if product_id in validation_products else "train"
        for image in product_images:
            relative_path = image.relative_to(data_dir / "images")
            label = (data_dir / "labels" / relative_path).with_suffix(".txt")
            if not label.is_file():
                raise ValueError(f"Thiếu file nhãn tương ứng với ảnh: {label}")
            destination_image = output_dir / "images" / split / relative_path
            destination_label = output_dir / "labels" / split / relative_path.with_suffix(".txt")
            destination_image.parent.mkdir(parents=True, exist_ok=True)
            destination_label.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(image, destination_image)
            shutil.copy2(label, destination_label)

    yaml_path = output_dir / "dataset.yaml"
    yaml_path.write_text(
        "path: .\\n"
        "train: images/train\\n"
        "val: images/val\\n"
        f"nc: {len(CLASS_NAMES)}\\n"
        f"names: {list(CLASS_NAMES)}\\n",
        encoding="utf-8",
    )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data_dir", required=True, type=Path, help="Dataset có images/ và labels/ theo YOLO format")
    parser.add_argument("--epochs", type=int, default=100)
    parser.add_argument(
        "--out",
        type=Path,
        default=Path("training/runs/detect/condition/weights/best.pt"),
        help="Đường dẫn file trọng số best.pt đầu ra",
    )
    args = parser.parse_args()

    data_dir = args.data_dir.resolve()
    output_path = args.out.resolve()
    with tempfile.TemporaryDirectory(prefix="unimart-yolo-detect-") as temporary_dir:
        temporary_path = Path(temporary_dir)
        prepared_dir = temporary_path / "dataset"
        run_dir = temporary_path / "run"
        prepare_dataset(data_dir, prepared_dir)

        model = YOLO("yolov8n.pt")
        model.train(
            data=str(prepared_dir / "dataset.yaml"),
            epochs=args.epochs,
            imgsz=640,
            batch=16,
            project=str(run_dir.parent),
            name=run_dir.name,
            exist_ok=True,
            pretrained=True,
        )

        trained_weights = run_dir / "weights" / "best.pt"
        if not trained_weights.is_file():
            raise FileNotFoundError(f"Không tìm thấy trọng số sau khi train: {trained_weights}")
        output_path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(trained_weights, output_path)

    print(f"Đã lưu model YOLOv8 detection tại {output_path}")


if __name__ == "__main__":
    main()
