# Architecture: dependency diagram

แผนภาพการพึ่งพา (dependency) ระหว่างชั้นและโมดูลของ workout-tracker วาดจาก import จริงในไฟล์ `.ts`/`.tsx` ทุกไฟล์ (ไม่นับไฟล์ test) ณ 2026-12-05 — ถ้าโครงสร้างเปลี่ยน (เพิ่มโดเมนใน `lib/`, ย้ายไฟล์ข้าม route) ให้อัปเดตไฟล์นี้ด้วย

กฎเบื้องหลังโครงสร้างนี้ (เช่น isolation ด้วย `user_id`, service ห้ามแตะ next-auth) อยู่ใน `CLAUDE.md` หัวข้อ Architecture / Gotchas

## 1. ชั้นของระบบ (request → ฐานข้อมูล)

```mermaid
flowchart TD
  proxy["proxy.ts<br/><small>route gate (auth.config)</small>"]
  pages["app/(app)/** pages<br/><small>server components</small>"]
  components["components/*<br/><small>ui, theme, exercises, landing</small>"]
  actions["lib/actions/*<br/><small>&quot;use server&quot; wrappers</small>"]
  services["lib/&lt;domain&gt;/service<br/><small>logic: (db, userId, ...)</small>"]
  helpers["Pure helpers<br/><small>lib/date, lib/pr, lib/validation</small>"]
  session["lib/session<br/><small>getAuthUser() / requireUserId()</small>"]
  authts["auth.ts<br/><small>Auth.js + Prisma adapter</small>"]
  db["lib/db.ts<br/><small>Prisma client + pg adapter</small>"]
  pg[("Postgres<br/><small>Supabase prod / Docker dev</small>")]

  proxy --> pages
  pages --> components
  pages --> actions
  pages --> services
  pages --> session
  components --> actions
  actions --> services
  actions --> session
  services --> helpers
  services --> db
  session --> authts
  authts --> db
  db --> pg

  classDef ui fill:#EEEDFE,stroke:#534AB7,color:#3C3489
  classDef server fill:#E1F5EE,stroke:#0F6E56,color:#085041
  classDef auth fill:#FAECE7,stroke:#993C1D,color:#712B13
  classDef leaf fill:#F1EFE8,stroke:#5F5E5A,color:#444441
  class pages,components ui
  class actions,services,db,pg server
  class proxy,session,authts auth
  class helpers leaf
```

สี: ม่วง = UI / route, เขียว = server / data, ส้ม = auth, เทา = pure (ไม่แตะ DB)

1. **`proxy.ts`** — ด่านแรกของทุก request ใช้ `auth.config` (edge-safe ไม่มี adapter) ตรวจว่าล็อกอินหรือยัง
2. **`app/(app)/**` pages** — server component เรียก `getAuthUser()` แล้วดึงข้อมูลจาก service ผ่าน `prisma` ได้ตรงๆ
3. **`components/*`** กับ **`lib/actions/*`** — component ฝั่ง client เรียก server action, action เป็นชั้นบางๆ: `requireUserId()` → เรียก service → `revalidatePath`
4. **`lib/<domain>/service`** — business logic ทั้งหมด รับ `(db, userId, ...)` เพื่อให้ test เรียกตรงได้
5. **`lib/db.ts`** — ไฟล์เดียวที่ import `@prisma/adapter-pg` / สร้าง client ที่คุยกับ Postgres

## 2. โมดูลโดเมนใน `lib/`

```mermaid
flowchart TD
  actions["lib/actions"]
  dashboard["lib/dashboard"]
  progress["lib/progress"]
  backup["lib/backup"]
  body["lib/body"]
  exercises["lib/exercises"]
  insights["lib/insights"]
  sessions["lib/sessions"]
  routines["lib/routines"]
  session["lib/session"]
  date["lib/date"]
  pr["lib/pr"]
  validation["lib/validation"]
  i18n["i18n/config"]

  actions --> backup & body & exercises & routines & sessions
  actions --> session
  dashboard --> sessions & pr & date
  dashboard -. current.ts .-> session
  exercises --> insights & pr & date
  insights --> sessions & routines & pr & date
  sessions --> routines & pr & date
  backup --> date
  body --> date
  progress --> pr
  routines --> validation
  sessions --> validation
  date --> i18n
  i18n --> validation

  classDef server fill:#E1F5EE,stroke:#0F6E56,color:#085041
  classDef auth fill:#FAECE7,stroke:#993C1D,color:#712B13
  classDef leaf fill:#F1EFE8,stroke:#5F5E5A,color:#444441
  class actions,dashboard,backup,body,exercises,insights,sessions,routines,progress server
  class session auth
  class date,pr,validation,i18n leaf
```

เพื่อให้อ่านง่าย แผนภาพนี้ตัดเส้นไป `lib/validation` จาก `actions`, `exercises`, `insights`, `backup` ออก และไม่ใส่ `lib/db` (ทุก service ใช้)

- โมดูลโดเมนใน `lib/` **ไม่มี import วนกัน** — ทุกเส้นไปจบที่ helper ล้วน `date`, `pr`, `validation`
- `lib/sessions` เป็นแกนกลาง: `dashboard` และ `insights` ต่อยอดจากมัน, `exercises` ต่อยอดจาก `insights` (เพื่อ weight step / progression)
- เส้นประ `dashboard → session` คือ `lib/dashboard/current.ts` (`getInProgressSessions` ห่อด้วย `cache()`) — ข้อยกเว้นเดียวที่ตั้งใจไว้ของกฎ "service ห้าม import `lib/session`/next-auth"
- ใน `lib/` ไม่มีไฟล์ไหน import `next-intl` — `lib/date` ใช้แค่ค่า `TIME_ZONE` จาก `i18n/config`

## จุดที่ควรรู้ (ไม่ได้ผิดกฎ แต่ไม่ตรงกับภาพ "ชั้นสะอาด")

- **route folder import ข้ามกัน** — `routines` ↔ `log` อ้างกันสองทาง:
  - `app/(app)/routines/StartRoutineButton.tsx` ใช้ `useStartSession` จาก `log/`
  - `app/(app)/log/StartSessionButtons.tsx` ใช้ `RoutinePreviewText` จาก `routines/`
  - `app/(app)/dashboard/BodyCard.tsx` ใช้ `DeltaBadge`, `GoalProgress` จาก `body/`
- **`components/ui` มีตัวที่เรียก server action เอง** — `ExercisePicker.tsx` เรียก `createCustomExercise` ตรงๆ (และ `components/theme/useSwitchLocale.ts` เรียก `setLocale`)
- **`i18n` → `lib/validation`** (เพื่อ `VALIDATION_KEYS`) เป็นจุดเดียวที่ config ชี้กลับเข้า `lib`
