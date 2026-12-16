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
