"""Synthetic Ceridian-style pay stubs (made-up people) + a schedule workbook, for tests."""
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
import openpyxl, datetime
def stub(c,name,no,start,end,payday,seq,earn,ded,tot):
    y=740
    def row(items):
        nonlocal y
        for x,s in items: c.drawString(x,y,s)
        y-=12
    c.setFont('Helvetica',7)
    row([(510,'3495-P'),(550,'1')])
    row([(44,name),(185,f'Employee # {no}'),(312,'Department # 100'),(393,'Period Start'),(448,f'{start} Payday {payday}')])
    row([(187,f'{no} 00'),(312,'Employer # 3495-P'),(393,'Period End'),(448,f'{end} Sequence {seq}')])
    row([(120,'STATEMENT OF EARNINGS'),(342,'EMPLOYEE DEDUCTIONS AND EMPLOYER CONTRIBUTIONS')])
    row([(66,'TYPE'),(112,'HOURS'),(147,'RATE'),(184,'AMOUNT'),(242,'Y.T.D.'),(302,'TYPE'),(348,'CURRENT'),(395,'Y.T.D.')])
    for i in range(max(len(earn),len(ded))):
        it=list(earn[i]) if i<len(earn) else []
        if i<len(ded): it+=ded[i]
        row(it)
    row([(55,'SUMMARY'),(114,'GROSS PAY'),(175,'DEDUCTIONS'),(245,'NET PAY')])
    row([(56,'Current')]);row([(132,tot[0]),(192,tot[1]),(256,tot[2])]);row([(47,'Year-to-date')]);row([(121,'9,999.00'),(185,'999.00'),(245,'9,000.00')])
    row([(40,'1658015 ONTARIO INC.')]);row([(133,name)]);row([(133,'1 TEST ST')])
    c.showPage();c.showPage()   # blank page after each stub, like Ceridian
c=canvas.Canvas('stubs_fake.pdf',pagesize=letter)
P=('2026/11/20','2026/12/03','2026/12/10')
stub(c,'PE PAT','0201',*P,'S9000001',[[(45,'REG 1.0'),(122,'70.00'),(150,'20.000'),(199,'1,400.00'),(245,'30,000.00')],[(45,'STAT 1.0'),(255,'500.00')],[(45,'VAC.PAY'),(203,'56.00'),(255,'1,200.00')]],[[(286,'FED.TAX'),(368,'100.00'),(406,'2,000.00')],[(286,'C.P.P.'),(368,'60.00'),(406,'1,000.00')]],('1,456.00','160.00','1,296.00'))
stub(c,'KC KIM','0202',*P,'S9000002',[[(45,'REG 1.0'),(122,'60.00'),(150,'18.750'),(199,'1,125.00'),(245,'20,000.00')]],[[(286,'FED.TAX'),(368,'90.00'),(406,'1,500.00')],[(286,'VACACC'),(406,'900.00')]],('1,125.00','90.00','1,035.00'))
stub(c,'OWNER STORE','0001',*P,'S9000003',[[(45,'SALARY'),(199,'1,925.00'),(245,'47,000.00')]],[[(286,'FED.TAX'),(368,'247.60'),(406,'6,000.38')]],('1,925.00','247.60','1,677.40'))
stub(c,'STRANGER SAM','0203',*P,'S9000004',[[(45,'REG 1.0'),(122,'10.00'),(150,'17.950'),(199,'179.50'),(245,'2,000.00')]],[],('179.50','0.00','179.50'))
c.save()
# final schedule workbook (same layout the Schedule import reads): week of Fri Dec 18 2026, Port Elgin
wb=openpyxl.Workbook();ws=wb.active;ws.title='Weekly Work Schedule'
ws['A1']='Week start';ws['B1']=(datetime.date(2026,12,18)-datetime.date(1899,12,30)).days
ws.append([]);ws.append(['','Employee','Friday','Saturday','Sunday','Monday','Tuesday','Wednesday','Thursday'])
ws.append(['','Pat PE','6am-4pm','6am-4pm','x','6am-4pm','6am-4pm','6am-2pm',''])     # 10+10+10+10+8 = 48 h
ws.append(['','Nobody Known','6am-2pm','','','','','',''])
wb.save('final_dec18.xlsx')
print('ok')
