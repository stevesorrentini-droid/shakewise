"""Makes test invoices for Shakewise's manual checklist. The distributor is made up."""
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from reportlab.lib.units import inch

LINES = [  # item code, description, pack, size, qty, unit price, extension
    ("10421", "BUFFALO TRACE BOURBON", "1/12", "750ML", "6", "27.75", "166.50"),
    ("10422", "BUFFALO TRACE BOURBON - FREE GOODS", "1/12", "750ML", "1", "0.00", "0.00"),
    ("20877", "TITOS HANDMADE VODKA", "1/6", "1.75L", "3", "32.50", "97.50"),
    ("31002", "JAMESON BLACK BARREL IRISH WHISKEY", "1/12", "750ML", "2", "38.00", "76.00"),
    ("40310", "KIM CRAWFORD SAUV BLANC", "CS", "750ML", "1", "144.00", "144.00"),
    ("40511", "LA MARCA PROSECCO", "1/12", "750ML", "12", "11.25", "135.00"),
    ("50220", "CAMPARI APERITIVO", "1/12", "1L", "2", "31.00", "62.00"),
    ("60101", "MODELO ESPECIAL 1/2 BBL KEG", "1", "1/2BBL", "1", "189.00", "189.00"),
    ("60102", "KEG DEPOSIT", "", "", "1", "30.00", "30.00"),
    ("60450", "MILLER LITE 12OZ CANS", "4/6", "12OZ", "2", "28.00", "56.00"),
    ("70015", "HAKUTSURU JUNMAI SAKE", "1/12", "720ML", "3", "14.50", "43.50"),
    ("80330", "LILLET BLANC", "1/12", "750ML", "2", "19.75", "39.50"),
    ("10421", "BUFFALO TRACE BOURBON (RETURN - DAMAGED)", "1/12", "750ML", "-1", "(27.75)", "(27.75)"),
    ("90001", "FUEL SURCHARGE", "", "", "1", "5.00", "5.00"),
    ("50410", "AMARO MONTENEGRO", "1/6", "750ML", "1", "34.00", "34.00"),
    ("50411", "HENDRICKS GIN", "1/12", "750ML", "2", "35.50", "71.00"),
    ("40990", "MEIOMI PINOT NOIR", "1/12", "750ML", "6", "16.80", "100.80"),
    ("20990", "CASAMIGOS BLANCO TEQUILA", "1/6", "750ML", "2", "44.00", "88.00"),
]

def header(c, page, pages):
    w, h = letter
    c.setFont("Helvetica-Bold", 16); c.drawString(0.6*inch, h-0.8*inch, "GULF COAST BEVERAGE CO.")
    c.setFont("Helvetica", 8.5)
    c.drawString(0.6*inch, h-1.0*inch, "Wine & Spirits Distributor  ·  1200 Harbor Industrial Pkwy, Tampa FL  ·  (sample invoice for testing)")
    c.setFont("Helvetica-Bold", 11); c.drawRightString(w-0.6*inch, h-0.8*inch, "INVOICE  #GC-448812")
    c.setFont("Helvetica", 9)
    c.drawRightString(w-0.6*inch, h-1.0*inch, "Date: 11/28/2026    Page %d of %d" % (page, pages))
    c.drawString(0.6*inch, h-1.35*inch, "Ship to: THE TEST BAR, 88 Main St, Parrish FL     Acct 33-90412     Terms: Net 30")
    y = h-1.75*inch
    c.setFont("Helvetica-Bold", 8.5)
    for x, t in [(0.6, "ITEM"), (1.25, "DESCRIPTION"), (4.55, "PACK"), (5.05, "SIZE"), (5.65, "QTY")]:
        c.drawString(x*inch, y, t)
    c.drawRightString(7.0*inch, y, "UNIT"); c.drawRightString(7.9*inch, y, "EXT")
    c.line(0.6*inch, y-4, 7.9*inch, y-4)
    return y - 18

def row(c, y, r):
    c.setFont("Helvetica", 8.5)
    code, desc, pack, size, qty, unit, ext = r
    c.drawString(0.6*inch, y, code); c.drawString(1.25*inch, y, desc); c.drawString(4.55*inch, y, pack)
    c.drawString(5.05*inch, y, size); c.drawString(5.7*inch, y, qty)
    c.drawRightString(7.0*inch, y, unit); c.drawRightString(7.9*inch, y, ext)

def make(path, lines_per_page):
    c = canvas.Canvas(path, pagesize=letter)
    chunks = [LINES[i:i+lines_per_page] for i in range(0, len(LINES), lines_per_page)]
    for p, chunk in enumerate(chunks, 1):
        y = header(c, p, len(chunks))
        for r in chunk:
            row(c, y, r); y -= 17
        if p == len(chunks):
            y -= 10; c.line(5.5*inch, y+8, 7.9*inch, y+8)
            c.setFont("Helvetica", 9)
            for label, val in [("Subtotal", "1,409.05"), ("FL excise tax", "38.12"), ("TOTAL DUE", "1,447.17")]:
                c.drawRightString(7.0*inch, y-6, label); c.drawRightString(7.9*inch, y-6, val); y -= 15
        else:
            c.setFont("Helvetica-Oblique", 8.5); c.drawRightString(7.9*inch, y-10, "Continued on next page")
        c.showPage()
    c.save()

make("shakewise-test-invoice-2-pages.pdf", 10)
make("shakewise-test-invoice-1-page.pdf", 20)
