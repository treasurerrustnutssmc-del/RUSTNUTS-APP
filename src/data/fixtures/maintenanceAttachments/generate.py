"""Synthetic, local-only binary fixtures. Regenerate with the bundled Pillow runtime."""
from pathlib import Path
from hashlib import sha256
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parent
image = Image.new("RGB", (320, 180), "white")
draw = ImageDraw.Draw(image)
draw.text((16, 16), "SYNTHETIC SERVICE RECEIPT", fill="black")
draw.text((16, 50), "Work: oil and filter", fill="black")
draw.text((16, 75), "For format tests only", fill="black")
draw.line((16, 110, 290, 110), fill="black", width=2)
for progressive, name in [(False, "receipt-baseline.jpg"), (True, "receipt-progressive.jpg")]:
    image.save(root / name, format="JPEG", quality=85, progressive=progressive)
Image.new("RGB", (4096, 2), "white").save(root / "boundary-4096.jpg", format="JPEG", quality=85)

content = b"BT /F1 12 Tf 20 130 Td (Synthetic service receipt) Tj 0 -24 Td (Format fixture only) Tj ET\n"
objects = [
    b"<< /Type /Catalog /Pages 2 0 R >>",
    b"<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 180] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    b"<< /Length " + str(len(content)).encode() + b" >>\nstream\n" + content + b"endstream",
]
for streamed, name in [(False, "receipt-table.pdf"), (True, "receipt-stream.pdf")]:
    body = bytearray(b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")
    offsets = [0]
    for number, value in enumerate(objects, 1):
        offsets.append(len(body))
        body.extend(str(number).encode() + b" 0 obj\n" + value + b"\nendobj\n")
    xref = len(body)
    if streamed:
        offsets.append(xref)
        data = b"\x00\x00\x00\x00\x00\xff\xff" + b"".join(b"\x01" + offset.to_bytes(4, "big") + b"\x00\x00" for offset in offsets[1:])
        body.extend(b"6 0 obj\n<< /Type /XRef /Size 7 /Root 1 0 R /W [1 4 2] /Length " + str(len(data)).encode() + b" >>\nstream\n")
        body.extend(data + b"\nendstream\nendobj\n")
    else:
        body.extend(b"xref\n0 6\n0000000000 65535 f \n")
        for offset in offsets[1:]:
            body.extend(f"{offset:010d} 00000 n \n".encode())
        body.extend(b"trailer\n<< /Size 6 /Root 1 0 R >>\n")
    body.extend(b"startxref\n" + str(xref).encode() + b"\n%%EOF\n")
    (root / name).write_bytes(body)

for path in sorted(root.iterdir()):
    if path.suffix in {".jpg", ".pdf"}:
        data = path.read_bytes()
        print(path.name, len(data), sha256(data).hexdigest())
        if path.suffix == ".jpg":
            # Pillow writes exactly one 18-byte JFIF APP0 segment immediately after SOI.
            assert data[2:6] == b"\xff\xe0\x00\x10"
            print("canonical", sha256(data[:2] + data[20:]).hexdigest())
