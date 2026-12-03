"""Verify native Chrome A4 exports; requires PyMuPDF, numpy and OpenCV.
Usage: python verifyCustomerTicketLayoutPdf.py output/pdf/ticket-layout
"""
import json, re, sys
from pathlib import Path
import pymupdf as fitz
import cv2
import numpy as np
folder = Path(sys.argv[1])
results = []
url = 'https://misechef.ai/store/misechef-s-grab-go-store'
for capacity in (4, 6, 8):
    pdf = fitz.open(folder / f'ordinary-{capacity}.pdf')
    assert len(pdf) == (3 if capacity == 4 else 2), (capacity, len(pdf))
    ids = []
    decoded = 0
    for page_index, page in enumerate(pdf):
        assert abs(page.rect.width - 595.28) < 1 and abs(page.rect.height - 841.89) < 1
        ids.extend(re.findall(r'QA-LAYOUT-\d{2}', page.get_text()))
        phones = [s for b in page.get_text('dict')['blocks'] if 'lines' in b for line in b['lines'] for s in line['spans'] if '+60 12 345 6789' in s['text']]
        count = min(capacity, 11 - page_index * capacity)
        assert len(phones) == count
        assert all(abs(s['size'] - 14) < .05 and s['flags'] & 16 for s in phones)
        margin = 6 * 72 / 25.4
        cell_width, cell_height = 99 * 72 / 25.4, 285 * 72 / 25.4 / (capacity / 2)
        for position in range(count):
            index = page_index * capacity + position
            col, row = position % 2, position // 2
            clip = fitz.Rect(margin + col * cell_width, margin + row * cell_height, margin + (col + 1) * cell_width, margin + (row + 1) * cell_height)
            text = ' '.join(page.get_text(clip=clip).split())
            for value in (f'QA-LAYOUT-{index+1:02}', '+60 12 345 6789', 'Lemon baked chicken with garlic rice', 'Brown rice', 'No cutlery please.', '47400 Petaling Jaya, Selangor', f'Meals: {index%3+1}', 'ABC1'):
                assert value in text, (capacity, index, value)
            pix = page.get_pixmap(matrix=fitz.Matrix(300 / 72, 300 / 72), clip=clip, alpha=False)
            pixels = np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, pix.n)
            value, _, _ = cv2.QRCodeDetector().detectAndDecode(pixels)
            assert value == url, (capacity, index, value)
            decoded += 1
        page.get_pixmap(matrix=fitz.Matrix(1.5, 1.5), alpha=False).save(folder / f'ordinary-{capacity}-page{page_index+1}.png')
    assert ids == [f'QA-LAYOUT-{i:02}' for i in range(1, 12)], ids
    results.append({'layout':capacity, 'pages':len(pdf), 'tickets':len(ids), 'qrDecoded':decoded, 'phone':'14pt bold', 'allImportantFields':'preserved'})
pdf = fitz.open(folder / 'long-8.pdf')
assert len(pdf) == 3
all_text = ' '.join(' '.join(page.get_text() for page in pdf).split())
for number in range(1, 5):
    assert all_text.count(f'Customized meal {number}') == 1
assert all_text.count('No garlic, no onions. Keep this meal separate.') == 4
assert 'Wilayah Persekutuan Kuala Lumpur, Malaysia' in all_text
assert 'Student: QA Ali, classroom 4B.' in all_text
assert all_text.count('QA-MIXED-') == 10
first = pdf[0]
margin = 6 * 72 / 25.4
cell_width = 99 * 72 / 25.4
cell_height = 285 * 72 / 25.4  # two slots: two columns, one full-height row
bounds = fitz.Rect(margin, margin, margin + cell_width, margin + cell_height)
for b in first.get_text('dict')['blocks']:
    for line in b.get('lines', []):
        for span in line['spans']:
            assert bounds.contains(fitz.Rect(span['bbox'])), span
first.get_pixmap(matrix=fitz.Matrix(1.5, 1.5), alpha=False).save(folder / 'long-8-page1.png')
long_qr = 0
for page, capacity, count in zip(pdf, (2, 8, 8), (1, 8, 2)):
    height = 285 * 72 / 25.4 / (capacity / 2)
    for position in range(count):
        col, row = position % 2, position // 2
        clip = fitz.Rect(margin + col * cell_width, margin + row * height, margin + (col + 1) * cell_width, margin + (row + 1) * height)
        pix = page.get_pixmap(matrix=fitz.Matrix(300 / 72, 300 / 72), clip=clip, alpha=False)
        pixels = np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, pix.n)
        value, _, _ = cv2.QRCodeDetector().detectAndDecode(pixels)
        assert value == url
        long_qr += 1
results.append({'qrDecoded':long_qr,'layout':'8 with oversized ticket','pages':3,'tickets':11,'onlyOversizedTicketEnlarged':True,'allImportantFields':'preserved'})
(folder / 'pdf-verification.json').write_text(json.dumps(results, indent=2)+'\n')
print(json.dumps(results))
