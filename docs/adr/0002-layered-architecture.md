# ADR 0002 — แยกชั้นแบบ clean architecture (function + type, port ต่อโดเมน)

- **สถานะ:** Accepted
- **วันที่:** 2026-12-06 (ทำเสร็จครบ phase 0–8; ประวัติแต่ละ phase อยู่ที่ `docs/refactor-plan.md`)
- **ขอบเขต:** โค้ดแอปทั้งหมดใน `app/`, `components/`, `lib/` — ไม่รวม schema/migration (ดู ADR 0001)

## Context

ก่อน refactor แต่ละโดเมนมี `lib/<domain>/service.ts` ที่รวมกฎธุรกิจ, query Prisma/`$queryRaw` และการ parse zod
ไว้ในฟังก์ชันเดียว:
- entity ใช้ row type ของ Prisma ตรงๆ (`Session = sessions`)
- บางหน้า query Prisma เอง
- server action บางตัว orchestrate หลายขั้นเอง
- presenter (`format*`) ปนอยู่ใน `lib/`
- UI import ข้าม route

ผลคือ:
- กฎธุรกิจทดสอบได้แค่ผ่าน Postgres จริง
- per-user isolation (เราปิด RLS และต่อ Postgres ตรง จึงต้องกรอง `user_id` เองทุก query) กระจายอยู่ทุกที่โดยไม่มีจุดพิสูจน์
- ไม่มีอะไรกันโค้ดใหม่ไม่ให้ข้ามชั้น

## Decision

1. **ชั้นต่อโดเมน** — dependency ชี้เข้าในเสมอ:
   - `model.ts`: type + กฎล้วน
   - `ports.ts`: interface ที่ use case ต้องการ
   - `use-cases.ts`: `fn(deps, userId, cmd)` โดย cmd ผ่านการ parse แล้ว
   - `prisma-adapter.ts`: `make<X>Deps(db)` implement port, map row → domain type
   - `lib/composition.ts`: composition root ไฟล์เดียวที่ต่อ adapter กับ `prisma`

   ส่วน server action / page เป็นแค่ controller: parse → use case กับ `deps.<domain>` → revalidate
2. **Function + type ไม่ใช้ class หรือ DI container:**
   - `deps` เป็น object ธรรมดา
   - use case รับ `Pick<XDeps, …>` เฉพาะ port ที่ใช้
   - test ส่ง fake/stub เข้าไปตรงๆ
3. **Isolation อยู่ใน adapter และพิสูจน์ด้วย contract:**
   - ทุก port method รับ `userId` และ implementation ต้อง scope เอง
   - `repository.contract.ts` ชุดเดียวรันทั้งกับ fake (`npm test`) และกับ Postgres (`test:db`) รวมเคส cross-user
4. **ข้ามโดเมนผ่าน adapter เท่านั้น:**
   - port ที่ต้องใช้ข้อมูลโดเมนอื่น ให้ adapter ของผู้ใช้เรียก **use case** ของโดเมนเจ้าของ
   - use case ไม่ import โดเมนอื่นเลย จึงไม่มี import วน
5. **Read side แบบ CQRS-lite:**
   - หน้า (dashboard, history, insights, สถิติ exercise, volume ของ body) อ่านผ่าน read-model port ที่คืน view shape ตรงๆ
   - read model เป็น SQL ล้วน จึงไม่มี fake/contract
   - use case ทดสอบด้วย stub deps; SQL + isolation ทดสอบที่ DB
   - backup ใช้หลักเดียวกัน เพราะงานจริงอยู่ใน SQL function `import_backup`
6. **Lint บังคับ boundary เป็น `error`** (`eslint.config.mjs`):
   - Prisma อยู่แค่ใน adapter / `lib/db.ts` / `lib/composition.ts` / test
   - model, ports, use cases และ pure helper ไม่ import framework, DB, adapter หรือ composition
   - action และ UI ไม่แตะ DB / adapter
   - `components/ui` ไม่เรียก action
   - โค้ดแอปไม่ import `testing/`
7. **ของสำหรับ test อยู่ใต้ `lib/*/testing/`:**
   - fake และ fixture
   - `db-fixtures.ts` เป็น API `*ForUser` เดิม เก็บไว้เป็น seed helper ของ DB test แทนที่จะเขียน seed ใหม่ทุกไฟล์

## Alternatives considered

- **คง `service.ts` แล้วแค่เพิ่ม test:** ไม่แก้ปัญหาที่กฎธุรกิจผูกกับ Prisma และ isolation ไม่มีจุดพิสูจน์ — **ปฏิเสธ**
- **Class + DI container** (เช่น repository class, inversify/tsyringe):
  - ได้ผลเท่ากับ function + object `deps` แต่ต้องมี boilerplate และ runtime เพิ่ม
  - ไม่เข้ากับ server component / server action ที่เป็นฟังก์ชัน — **ปฏิเสธ**
- **Read model รวมก้อนเดียว (`TrainingReadModel`):**
  - เคยอยู่ในแผน Phase 6 แต่จะกลายเป็น god-port
  - เลือกแยก read port ตามโดเมนเจ้าของข้อมูลแทน
- **ใช้ RLS ของ Postgres แทนการ scope ใน adapter:**
  - ต้องตั้ง role/session variable ต่อ request บน connection ที่ pool ผ่าน pgbouncer
  - ไม่คุ้มสำหรับแอปผู้ใช้น้อย
  - การ scope ใน adapter + contract test พิสูจน์ได้ตรงกว่า (ดู ADR 0001 เรื่องการเลิกพึ่ง Supabase)
- **ลบ `db-fixtures.ts` แล้วให้ test เรียก use case + `deps` ตรงๆ:**
  - ต้องแก้ DB test หลายสิบไฟล์โดยไม่ได้ประโยชน์ด้าน production
  - เก็บไว้และให้ lint กันการรั่วแทน

## Consequences

- **ข้อดี:**
  - กฎธุรกิจทดสอบได้โดยไม่ต้องมี DB (`npm test` ใช้ fake)
  - isolation มี test เดียวที่ใช้ซ้ำทั้ง fake และ Postgres
  - หน้าและ action บาง
  - การละเมิดชั้นถูกจับตอน `npm run lint`
- **ข้อเสีย:**
  - มีไฟล์ต่อโดเมนมากขึ้น (model/ports/use-cases/adapter/fake/contract)
  - เพิ่ม port method ต้องแก้ทั้ง port, adapter, fake และ contract
  - read model ไม่มี fake จึงต้องพึ่ง DB test
- **กติกาต่อจากนี้:**
  - โดเมนใหม่ตามรูปแบบเดียวกัน
  - port method ใหม่ต้องมีเคส cross-user ใน contract (หรือใน `prisma-adapter.test.ts` สำหรับ read model)
  - pure module ใหม่ให้เพิ่มเข้า `PURE_FILES` ใน `eslint.config.mjs`
