from io import BytesIO
from pathlib import Path
import runpy
import unittest

from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

inspect = runpy.run_path(str(Path(__file__).parents[1] / "scripts/check-clipping.py"))["inspect"]


class ClippingTests(unittest.TestCase):
    def test_only_lost_lettering_is_reported(self):
        writer = PdfWriter()
        for x, width, height in [(10, 120, 80), (49, 842, 1191)]:
            page = writer.add_blank_page(width, height)
            page["/Resources"][NameObject("/Font")] = DictionaryObject()
            font = DictionaryObject()
            for key, value in [("/Type", "/Font"), ("/Subtype", "/Type1"), ("/BaseFont", "/Helvetica")]:
                font[NameObject(key)] = NameObject(value)
            page["/Resources"]["/Font"][NameObject("/F")] = font
            stream = DecodedStreamObject()
            stream.set_data(
                f"q 5 5 100 70 re W n 10 10 60 50 re W* n 0 0 120 80 re f "
                f"1 g BT /F 14 Tf {x} 25 Td (Label) Tj ET Q".encode()
            )
            page.replace_contents(stream)
        data = BytesIO()
        writer.write(data)
        (number, bounds), = inspect(data.getvalue())
        self.assertEqual(number, 2)
        self.assertAlmostEqual(bounds[0], 70, delta=0.3)
