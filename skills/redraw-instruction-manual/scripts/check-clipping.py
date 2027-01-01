"""Compare live lettering in a PDF with and without page-stream clipping paths."""

import argparse
from io import BytesIO
from pathlib import Path
import sys

import pypdfium2 as pdfium
from PIL import ImageChops
from pypdf import PdfReader, PdfWriter


MAX_SIDE = 7200


def without_clips(data):
    writer = PdfWriter()
    for source in PdfReader(BytesIO(data)).pages:
        page = writer.add_page(source)
        stream = page.get_contents()
        if stream is not None:
            stream.operations = [(args, op) for args, op in stream.operations if op not in (b'W', b'W*')]
            page.replace_contents(stream)
    output = BytesIO()
    writer.write(output)
    return output.getvalue()


def text_layer(page, scale):
    # Preserve the glyphs' own clips but exclude intentional line-art crops.
    for obj in page.get_objects(max_depth=1):
        if obj.type == pdfium.raw.FPDF_PAGEOBJ_FORM:
            raise ValueError('Nested PDF forms require separate inspection')
        if obj.type != pdfium.raw.FPDF_PAGEOBJ_TEXT:
            if not pdfium.raw.FPDFPageObj_SetIsActive(obj, False):
                raise ValueError('Cannot isolate text')
    bitmap = page.render(scale=scale, fill_color=(0, 0, 0, 0))
    try:
        return bitmap.to_pil().getchannel('A')
    finally:
        bitmap.close()


def inspect(data):
    with pdfium.PdfDocument(data) as actual, pdfium.PdfDocument(without_clips(data)) as exposed:
        for index in range(len(actual)):
            page = actual[index]
            reference = exposed[index]
            try:
                scale = min(8, MAX_SIDE / max(page.get_size()))
                loss = ImageChops.subtract(text_layer(reference, scale), text_layer(page, scale))
                # Ignore faint antialiasing at the clip boundary.
                bounds = loss.point(lambda v: 255 if v > 55 else 0).getbbox()
                if bounds:
                    yield index + 1, tuple(round(p / scale, 1) for p in bounds)
            finally:
                page.close()
                reference.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('files', type=Path, nargs='+')
    failures = 0
    for file in parser.parse_args().files:
        try:
            for number, bounds in inspect(file.read_bytes()):
                print(f'{file} page {number} — clipped text near {bounds} pt from top left', file=sys.stderr)
                failures += 1
        except Exception as exc:
            print(f'{file} — clipping check incomplete ({exc})', file=sys.stderr)
            failures += 1
    if not failures:
        print('No clipped page-stream text detected')
    return int(bool(failures))


if __name__ == '__main__':
    sys.exit(main())
