# Stock Issue System — เอกสารส่งต่องาน

## สลับโฟลเดอร์รูปตามเครื่องที่รัน API

- รันผ่านโปรไฟล์ `http`/`https` ในเครื่อง: ใช้ environment `Development` ตาม `Properties/launchSettings.json` และอ่าน `ProductImages:Path` จาก `appsettings.Development.json` เป็น `W:\PictureCenter\Supplyes\Express`
- บน IIS: ใช้ environment `Production` (ค่าเริ่มต้นหากไม่ได้กำหนด environment) และอ่าน `appsettings.Production.json` เป็น `\\pluto\data\PictureCenter\Supplyes\Express` ซึ่งเป็นโฟลเดอร์เดียวกับไดรฟ์ W: ในเครื่องพัฒนา ต้องนำไฟล์นี้ไปพร้อมผล publish ด้วย
- หาก IIS เคยตั้ง `ASPNETCORE_ENVIRONMENT` หรือ `DOTNET_ENVIRONMENT` เป็น Development ให้เปลี่ยนเป็น Production ให้ตรงกัน แล้ว Recycle Application Pool
- ตั้งค่าเฉพาะเครื่องโดย environment variable `ProductImages__Path` ได้ ค่านี้มีลำดับความสำคัญเหนือไฟล์ JSON
- รูปสินค้าทั้งอ่านและอัปโหลดใช้โฟลเดอร์แชร์เดียวกันทั้งเครื่องพัฒนาและเซิร์ฟเวอร์ ไม่ต้องคัดลอกหรือซิงก์รูป การสลับนี้เป็นของ backend และไม่ขึ้นกับตัวเลือก API ใน frontend
- บัญชี Application Pool ต้องได้รับสิทธิ์อ่าน/เขียนทั้ง Share และ NTFS ของโฟลเดอร์ Express การตั้งค่าพาธไม่ใช่การให้สิทธิ์เข้าถึง

เอกสารนี้ใช้สำหรับย้ายงานไปเครื่องใหม่หรือส่งต่อให้ Codex คน/เครื่องอื่นอ่านก่อนเริ่มแก้ไข

## ภาพรวม

ระบบจัดการคลังสินค้าและการเบิกสินค้าในองค์กร แบ่งเป็น 2 ฝั่ง

| ฝั่ง | หน้าที่ |
| --- | --- |
| HR / เจ้าหน้าที่คลัง | จัดการสินค้า รับเข้า FIFO ปรับสต๊อก จัดคำขอเบิก รายงาน ผู้ขาย พนักงาน และแผนก |
| ผู้ขอเบิก | เข้าด้วยแผนก/รหัสพนักงาน ค้นหาสินค้า ส่งคำขอเบิก และติดตามสถานะ |

## โครงสร้างโปรเจกต์

```text
backend/src/StockIssueSystem.Api/  # ASP.NET Core Web API (.NET 8)
frontend/                          # React + Vite + MUI
frontend/src/request/               # หน้าผู้ขอเบิก
frontend/src/layouts/               # Layout หน้า Login HR
```

## เทคโนโลยี

- Backend: ASP.NET Core `net8.0`, Entity Framework Core 8, SQL Server
- Frontend: React 19, Vite, Material UI, Zustand, Axios
- Server: IIS

## การเชื่อมต่อ API

### เครื่องพัฒนา

ไฟล์ `frontend/.env`

```env
VITE_API_USE_SERVER=false
VITE_LOCAL_API_BASE_URL=http://localhost:5208/api
VITE_SERVER_API_BASE_URL=http://192.168.0.13:96/api
```

เปลี่ยน `VITE_API_USE_SERVER` เป็น `true` เมื่อต้องการทดสอบกับ API บนเซิร์ฟเวอร์ แล้ว restart `npm run dev`

### Production

ไฟล์ `frontend/.env.production` ถูกตั้งให้ใช้ API บนเซิร์ฟเวอร์อัตโนมัติ

```text
Frontend: http://192.168.0.13:9400
Backend:  http://192.168.0.13:96/api
Health:   http://192.168.0.13:96/api/health
```

> ห้ามใช้พอร์ต 95 จาก Browser เพราะ Chrome/Edge บล็อกเป็น unsafe port. ปัจจุบันเปลี่ยน API เป็นพอร์ต 96 แล้ว

## การ Build และ Deploy

### Backend

```powershell
dotnet publish backend/src/StockIssueSystem.Api/StockIssueSystem.Api.csproj -c Release -o backend/publish
```

นำไฟล์ทั้งหมดจาก `backend/publish` ไปทับ Physical Path ของ IIS API แล้ว Restart Site

ข้อกำหนด IIS:

- Application Pool: `No Managed Code`, Integrated pipeline
- Server ต้องมี ASP.NET Core Hosting Bundle 8
- IIS Binding API: port 96
- เปิด Firewall TCP 96

### Frontend

```powershell
cd frontend
npm run build
```

นำไฟล์ทั้งหมดจาก `frontend/dist` ไปทับ Physical Path ของ IIS เว็บพอร์ต 9400 แล้ว Restart Site

ต้องนำ `web.config` ที่อยู่ใน `frontend/dist` ขึ้นไปด้วย เพราะใช้รองรับ React routes เช่น `/login`, `/request`, `/dashboard`

## ระบบที่ทำแล้ว

### คลังสินค้า / HR

- Dashboard และกราฟแนวโน้ม
- สินค้าและหมวดหมู่สินค้า พร้อม Import/Export Excel และรูปสินค้า
- หน่วยรับเข้า/เบิกออก และ Conversion quantity
- รับสินค้าเข้า พร้อม PO/Invoice, ราคาซื้อ, ผู้ขาย และ FIFO cost lots
- ผู้ขาย: เพิ่ม แก้ไข ปิดใช้งาน สรุปยอดซื้อ และขยายดูรายการรับเข้า
- ยอดคงเหลือ ต้นทุน FIFO สถานะพร้อมเบิก/ใกล้หมด/หมด
- ปรับสต๊อก พร้อมบันทึกเหตุผล
- รายการขอเบิก จัดของ ตัดสต๊อก และรองรับเบิกด่วน
- ประวัติรับเข้า/เบิก พร้อมแผนกผู้เบิก
- รายงานการเบิก สินค้าที่เบิกเยอะสุด และยอดซื้อแยกผู้ขาย
- ผู้ใช้งาน แผนก สิทธิ์เมนู และสิทธิ์เมนูผู้ขาย
- Audit Log สำหรับ API ที่มีการเขียนข้อมูล

### ผู้ขอเบิก

- เลือกแผนกและกรอกรหัสพนักงานเพื่อเข้าสู่ระบบ
- ดูสินค้า ค้นหาสินค้า ดูยอดคงเหลือ
- สร้างและส่งคำขอเบิก
- ดูสถานะและประวัติคำขอ

### Login UI

- หน้า HR และผู้ขอเบิกเป็น Two-column warehouse login
- รูปพื้นหลัง: `frontend/public/login-bg.png`
- มีหุ่นยนต์ LED ขยับตาตามเมาส์
- HR: คลิก Password แล้วหุ่นปิดตา, ชี้ปุ่ม Login แล้วหัวเราะ/ส่ายหัว
- User: คลิกรหัสพนักงานแล้วหุ่นปิดตา, ชี้ปุ่ม Login แล้วหัวเราะ/ส่ายหัว

## ไฟล์สำคัญ

| งาน | ไฟล์ |
| --- | --- |
| API Axios + API selector | `frontend/src/api/api.js`, `frontend/src/api/apiConfig.js` |
| HR Login | `frontend/src/layouts/LoginLayout.jsx`, `frontend/src/layouts/LoginLayout.css`, `frontend/src/components/LoginPanel.jsx`, `frontend/src/components/LoginPanel.css` |
| User Login | `frontend/src/request/pages/RequestLoginPage.jsx`, `frontend/src/request/pages/RequestLoginPage.css` |
| สินค้า/สต๊อก/ผู้ขาย | `frontend/src/stock/components/InventoryWorkspace.jsx` |
| Backend startup/CORS/schema preparation | `backend/src/StockIssueSystem.Api/Program.cs` |
| Database model | `backend/src/StockIssueSystem.Api/Data/AppDbContext.cs` |
| ตรวจรับระบบ | `SYSTEM_ACCEPTANCE_CHECKLIST.md` |

## ข้อควรระวัง

- อย่า commit หรือส่งต่อรหัสผ่าน Database ใน `appsettings.json`
- ก่อนลบข้อมูล Database ต้องตกลงก่อนว่าจะเก็บ `Department`, `Employee`, `Menu`, `Permission`, `Status` หรือไม่
- Frontend bundle มีขนาดใหญ่กว่า 500 KB; เป็น Vite warning ไม่ใช่ build failure
- `frontend/.env` ถูกใช้ตอน `npm run dev`; `.env.production` ถูกใช้ตอน `npm run build`
- หลังแก้ `.env` ต้อง restart Vite dev server หรือ build ใหม่
- CORS ของ Backend ต้องมี origin ของ IIS Frontend (`http://192.168.0.13:9400`)

## สถานะล่าสุดที่ตรวจแล้ว

- Backend .NET 8 build ผ่าน ไม่มี Warning/Error
- Frontend production build ผ่าน
- Server API health ตอบ `Healthy` เมื่อ 24 สิงหาคม 2026
- หน้า IIS Frontend ต้องมี `web.config` เพื่อไม่ให้ `/login` ขึ้น 404

## งานถัดไปที่แนะนำ

- ตรวจรับตาม `SYSTEM_ACCEPTANCE_CHECKLIST.md` กับผู้ใช้งานจริง
- ตัดสินใจชุดข้อมูลเริ่มต้นก่อนลบข้อมูลทดสอบ
- เปลี่ยน Database credential ไปใช้ Secret/Environment Variable ก่อนใช้งานจริงในระยะยาว

## 2026-11-14 ยอดยกมารอต้นทุน
- Product.PendingOpeningQty เก็บยอดตรวจนับที่ยังไม่มีราคา แยกจาก StockBalance และ FIFO; ห้ามรวมในยอดเบิกได้/มูลค่าที่ทราบต้นทุน
- นำเข้า 75 รายการ รวม 4,040 หน่วยตามหน่วยเบิกแต่ละสินค้า จาก .tmp/stock3-plan.json (ไฟล์ stock(3)); ไม่สร้างล็อตราคา 0
- Migration 20261114092053_AddPendingOpeningQty ลงฐาน StockIssueSystem ที่ 192.168.0.12 แล้วพร้อม EF history
- Backup: D:\Stock Issue System\.tmp\database-backups\pending-opening-20261114-162905.xml
- ProductReadiness.ValidateForIssue บล็อกคำขอและ FIFO; Validate เดิมยังอนุญาตรับเข้าปกติ
- หน้า User/HR แสดงยอดรอต้นทุนและแจ้งเตือนเมื่อเลือกเบิก; หน้าสินค้า/Excel แยกยอดรอต้นทุน
- ยังไม่มีหน้าจอยืนยันต้นทุนยอดยกมา: เมื่อได้ราคา ต้องสร้างเอกสาร/ล็อต FIFO และเพิ่ม StockBalance เท่ากับยอดรอ แล้วล้าง PendingOpeningQty ใน transaction เดียว ห้ามล้างสถานะอย่างเดียวหรือรับจำนวนซ้ำ
- Backend/frontend build ผ่าน; ProductReadinessChecks ครอบคลุม pending block, normal receiving, complete product, missing unit
- ต้อง publish Backend และนำ frontend/dist ขึ้นเซิร์ฟเวอร์ก่อนใช้ UI ใหม่บน IIS; ยังไม่ได้ deploy

## 2026-11-14 เปลี่ยนยอดรอต้นทุนเป็นต้นทุนชั่วคราวตามคำสั่งผู้ใช้
- ยกเลิกการพัก 75 รายการจาก stock(3): สร้าง RECEIVE HeaderId=200, ReceiveNo=OPEN-TEMP1-20261114 และ FIFO 75 ล็อต ที่ UnitCost=1 บาท/หน่วยเบิก
- เพิ่ม StockBalance รวม 4,040 หน่วยและล้าง PendingOpeningQty ของรายการชุดนี้ใน transaction เดียว; ไม่แก้ 155 รายการที่มีราคาจริง
- Header/Detail ระบุว่าต้นทุนชั่วคราว รอราคาจริง ไม่มี VAT เพิ่ม
- Manifest สำหรับแก้ราคาภายหลัง: artifacts/temporary-cost-1-baht.csv ระบุ ProductId, HeaderId, DetailId, CostLotId
- Backup: D:\Stock Issue System\.tmp\database-backups\before-temp-cost-1-20261114-165153.xml
- เมื่อได้รับราคาจริงต้องตรวจ StockIssueCost ที่อ้าง CostLotId เหล่านี้และยอดรวมเอกสารด้วย ไม่ใช่เปลี่ยน UnitCost ในล็อตอย่างเดียว และห้ามรับจำนวนชุดนี้ซ้ำ
- ตรวจ API products 75 รายการ: PendingOpeningQty=0, StockQty ตรง manifest, CurrentUnitCost=1

## 2026-11-24 ราคา stock(4) และลบสินค้าแถวสีแดง
- ต้นทาง C:\Users\kritsanatorns\Downloads\ข้อมูล stock(4).xlsx; J = ราคาต่อหน่วยเบิก ตามที่ผู้ใช้ยืนยันเดิม
- แก้ StockCostLot.UnitCost 76 ล็อต: ทั้ง 75 ล็อตชั่วคราว HeaderId=200 และปากกาลูกลื่นแดงจาก 5 เป็น 3.50 บาทใน HeaderId=199
- ปรับ StockDetail.CostLot/Remark ของรับเข้า และ StockHeader.PurchaseSubtotal ของ199/200
- แก้ StockIssueCost191 (ถ่านแพ2032 จำนวน2 x45=90) และ192 (ตระกร้าถังขยะเล็ก จำนวน1 x30=30) ให้สะท้อนราคาจริง
- ไม่ปรับจำนวนสต็อก/ยอดรับ/ยอดเบิก ไม่ใส่ยอด Excel ซ้ำ ไม่เปลี่ยนซัพพลายเออร์และรูป
- แถวแดง25: ลบเพิ่ม22รายการ (ไม่มี stock/history), อีก3ลบไปแล้ว; ไม่ลบไฟล์รูปส่วนกลาง
- Backup: D:\Stock Issue System\.tmp\database-backups\stock4-before-update-20261124-123941.xml
- Reports: artifacts/stock4-price-changes-20261124.csv, artifacts/stock4-deleted-products-20261124.csv
- รายการที่ไม่มีรหัสจริงยังไม่เพิ่มตามคำสั่งเดิม; รายการไม่มีล็อต/ยอดศูนย์ไม่มีช่องราคามาสเตอร์ ระบบใช้ราคาตามล็อตรับเข้า

## 2026-11-24 แก้จำนวนยอดตั้งต้นตาม stock(4) หักเบิกเดิม
- ผู้ใช้ยืนยันใช้ Excel เป็นยอดตั้งต้นแล้วหักที่เบิกไปแล้ว ไม่ใช่ทับยอดปัจจุบัน
- แก้15รายการ: เพิ่มยอดตั้งต้น14รายการรวม429หน่วย และลดถุงพลาสติกใส20x30จาก10เป็น0; ยอดสุทธิเพิ่ม419
- เพิ่ม14รายละเอียด/ล็อตในเอกสารยอดตั้งต้น199 และแก้ล็อต636/รายละเอียด1122เป็น0; คำนวณ PurchaseSubtotal199 ใหม่
- คง StockIssueCost และรายการเบิกเดิม; ถ่านแพ2032เหลือ5, ตระกร้าถังขยะเล็กเหลือ1
- ตรวจ343สินค้าที่จับคู่ได้และไม่ใช่แถวแดง: Balance=ยอดExcel-จำนวนที่เบิก และเท่ากับ FIFO RemainingQty
- Backup: D:\Stock Issue System\.tmp\database-backups\stock4-opening-before-correction-20261124-124933.xml
- Report: artifacts/stock4-opening-corrections-20261124.csv
