"""Make the blank Fuel Shrink Log template the app fills in (build/app/templates/fuel-shrink-template.xlsx)
from the owner's yearly 'Gasoline Shrinkage Control Log' workbook. The template is a public file on the website, so the
day numbers, the station number, cached formula results and the author/SharePoint details are taken out.
Usage: python3 -I tools/make_shrink_template.py <source.xlsx> <out.xlsx>"""
import re, sys, zipfile
src, out = sys.argv[1], sys.argv[2]
zin = zipfile.ZipFile(src)
DAYCOLS = 'DEFHIJLMN'
day_rows = {b + d for b in (5, 14, 23, 32) for d in range(7)}
drop = {n for n in zin.namelist() if n.startswith('customXml/') or n == 'docProps/custom.xml'}
def clean_sheet(x, first):
    def cell(m):
        ref, attrs, body = m.group(1), m.group(2), m.group(3) or ''
        col, row = re.match(r'([A-Z]+)(\d+)', ref).groups(); row = int(row)
        if (col in DAYCOLS and row in day_rows and '<f' not in body) or (first and ref == 'J1'):
            return f'<c r="{ref}"{re.sub(r" t=\"\\w+\"", "", attrs)}/>'
        return m.group(0)
    x = re.sub(r'<c r="([A-Z]+\d+)"([^>]*?)(?:/>|>(.*?)</c>)', cell, x)
    return re.sub(r'(</f>)<v>[^<]*</v>', r'\1', x)   # no stale cached totals: Excel recalculates on open
zout = zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED)
for n in zin.namelist():
    if n in drop: continue
    d = zin.read(n)
    if n.startswith('xl/worksheets/sheet') and n.endswith('.xml'):
        d = clean_sheet(d.decode(), n.endswith('/sheet1.xml')).encode()
    elif n == 'xl/workbook.xml':
        d = re.sub(rb'<calcPr([^>]*)/>', rb'<calcPr\1 fullCalcOnLoad="1"/>', d)
        d = re.sub(rb'<mc:AlternateContent[^>]*>(?:(?!</mc:AlternateContent>).)*absPath.*?</mc:AlternateContent>', b'', d, flags=re.S)   # the owner's file path
    elif n == 'xl/_rels/workbook.xml.rels':
        d = re.sub(rb'<Relationship [^>]*customXml[^>]*/>', b'', d)
    elif n == '_rels/.rels':
        d = re.sub(rb'<Relationship [^>]*custom-properties[^>]*/>', b'', d)
    elif n == '[Content_Types].xml':
        d = re.sub(rb'<Override PartName="/(customXml/[^"]*|docProps/custom.xml)"[^>]*/>', b'', d)
    elif n == 'docProps/core.xml':
        d = re.sub(rb'<(dc:creator|cp:lastModifiedBy)>[^<]*<', rb'<\1><', d)
        d = re.sub(rb'<cp:lastPrinted>[^<]*</cp:lastPrinted>', b'', d)
    elif n == 'docProps/app.xml':
        d = re.sub(rb'<Company>[^<]*</Company>', b'<Company></Company>', d)
    zout.writestr(zin.getinfo(n), d)
zout.close()

# The printout copies the workbook's own look: write the layout of one 4-week tab (print area A1:O40) as JSON
# next to the template. Cells: [font size, bold, align, left, right, top, bottom border, diagonal-up, fill, number format, text].
import json, openpyxl
wbk = openpyxl.load_workbook(src); ws = wbk['Weeks 45-48']; first = wbk['Weeks 1-4']   # later tabs copy their headings from Weeks 1-4
B = lambda s: {'thin': 1, 'double': 2, 'medium': 3}.get(s or '', 0)
cells = {}
for row in ws.iter_rows(min_row=1, max_row=40, max_col=15):
    for c in row:
        b = c.border; fill = c.fill.fill_type
        cells[c.coordinate] = [c.font.sz or 10, 1 if c.font.b else 0, c.alignment.horizontal or '', B(b.left.style), B(b.right.style), B(b.top.style), B(b.bottom.style),
                               1 if (b.diagonalUp and b.diagonal and b.diagonal.style) else 0, 'gray' if fill == 'gray0625' else '', c.number_format,
                               next((v for v in (c.value, first[c.coordinate].value if c.row == 4 else None) if isinstance(v, str) and not v.startswith('=')), '')]   # printed text (headings, day letters, Total)
widths = [8.43] * 15
for cd in ws.column_dimensions.values():   # a <col> entry can cover several columns (min..max)
    for i in range(cd.min, min(cd.max, 15) + 1): widths[i - 1] = cd.width
layout = {'cols': widths,
          'rows': [ws.row_dimensions[r].height or 12.75 for r in range(1, 41)],
          'merges': [str(m) for m in ws.merged_cells.ranges],
          'margins': {k: getattr(ws.page_margins, k) for k in ('left', 'right', 'top', 'bottom', 'header', 'footer')},
          'footer': (ws.oddFooter.center.text or ''), 'title': ws['A1'].value, 'cells': cells}
json.dump(layout, open(out.replace('-template.xlsx', '-layout.json'), 'w'), separators=(',', ':'))
