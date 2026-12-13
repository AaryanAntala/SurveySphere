# Rebuilds SurveySphere-pitch-deck.pptx from the PDF: one full-slide image per page, page text in the notes.
# Run from deck/pitch after building the PDF:  python make-pptx.py   (needs: pip install pymupdf python-pptx)
import io
import pymupdf
from pptx import Presentation
from pptx.util import Emu

doc = pymupdf.open('SurveySphere-pitch-deck.pdf')
r = doc[0].rect
prs = Presentation()
prs.slide_width = Emu(12192000)
prs.slide_height = Emu(int(12192000 * r.height / r.width))
for page in doc:
    s = prs.slides.add_slide(prs.slide_layouts[6])
    s.shapes.add_picture(io.BytesIO(page.get_pixmap(dpi=200).tobytes('png')), 0, 0, prs.slide_width, prs.slide_height)
    s.notes_slide.notes_text_frame.text = page.get_text()
prs.save('SurveySphere-pitch-deck.pptx')
print(f'{len(doc)} slides written to SurveySphere-pitch-deck.pptx')
