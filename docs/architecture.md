# Architecture: dependency diagram

แผนภาพการพึ่งพา (dependency) ระหว่างชั้นและโมดูลของ workout-tracker วาดจาก import จริงในไฟล์ `.ts`/`.tsx` ทุกไฟล์ (ไม่นับไฟล์ test และ `testing/`) ณ 2026-12-06 หลัง refactor เสร็จ (ประวัติอยู่ที่ `docs/refactor-plan.md`, เหตุผลอยู่ที่ `docs/adr/0002-layered-architecture.md`) ถ้าโครงสร้างเปลี่ยน (เพิ่มโดเมนใน `lib/`, เพิ่ม port ข้ามโดเมน) ให้อัปเดตไฟล์นี้ด้วย

กฎในหน้านี้ส่วนใหญ่ **`eslint.config.mjs` บังคับเป็น error** (`npm run lint`) ส่วนกฎที่ lint ตรวจไม่ได้ (isolation ด้วย `user_id`) พิสูจน์ด้วย test (`repository.contract.ts`, `prisma-adapter.test.ts`) — รายละเอียดอยู่ใน `CLAUDE.md` หัวข้อ Architecture / Gotchas

## 1. ชั้นของระบบ (request → ฐานข้อมูล)

```mermaid
flowchart TD
  proxy["proxy.ts<br/><small>route gate (auth.config)</small>"]
  pages["app/(app)/** pages<br/><small>server components</small>"]
  components["components/*<br/><small>ui, theme, exercises, sessions</small>"]
  actions["lib/actions/*<br/><small>&quot;use server&quot;: parse → use case</small>"]
  composition["lib/composition.ts<br/><small>deps = adapters wired to prisma</small>"]
  usecases["lib/&lt;domain&gt;/use-cases.ts<br/><small>fn(deps, userId, cmd)</small>"]
  ports["lib/&lt;domain&gt;/ports.ts<br/><small>interfaces, scoped by userId</small>"]
  model["model.ts + pure helpers<br/><small>types, rules, date, pr, validation</small>"]
  adapters["lib/&lt;domain&gt;/prisma-adapter.ts<br/><small>queries, transactions, row mapping</small>"]
  session["lib/session<br/><small>getAuthUser() / requireUserId()</small>"]
  authts["auth.ts<br/><small>Auth.js + Prisma adapter</small>"]
  db["lib/db.ts<br/><small>Prisma client + pg adapter</small>"]
  pg[("Postgres<br/><small>Supabase prod / Docker dev</small>")]

  proxy --> pages
  pages --> components
  pages --> usecases
  pages --> composition
  pages --> session
  components --> actions
  actions --> usecases
  actions --> composition
  actions --> session
  usecases --> ports
  usecases --> model
  adapters -. implements .-> ports
  adapters --> model
  composition --> adapters
  composition --> db
  adapters --> db
  session --> authts
  authts --> db
  db --> pg

  classDef ui fill:#EEEDFE,stroke:#534AB7,color:#3C3489
  classDef app fill:#E1F5EE,stroke:#0F6E56,color:#085041
  classDef infra fill:#E6F1FB,stroke:#185FA5,color:#0C447C
  classDef auth fill:#FAECE7,stroke:#993C1D,color:#712B13
  classDef leaf fill:#F1EFE8,stroke:#5F5E5A,color:#444441
  class pages,components ui
  class actions,usecases,ports app
  class composition,adapters,db,pg infra
  class proxy,session,authts auth
  class model leaf
```

สี: ม่วง = UI / route, เขียว = application (controller, use case, port), น้ำเงิน = infrastructure (Prisma), ส้ม = auth, เทา = pure (ไม่แตะ DB และ framework)

1. **`proxy.ts`** — ด่านแรกของทุก request ใช้ `auth.config` (edge-safe ไม่มี adapter) ตรวจว่าล็อกอินหรือยัง
2. **`app/(app)/**` pages** — server component เรียก `getAuthUser()` แล้วเรียก use case ด้วย `deps.<domain>` จาก `lib/composition` (หน้าไม่ import `@/lib/db`, `@prisma/*` หรือ adapter)
3. **`components/*`** กับ **`lib/actions/*`** — component ฝั่ง client เรียก server action; action เป็นชั้นบาง: `requireUserId()` → parse input (zod / `parse…` ของโดเมน) → use case กับ `deps` → `revalidatePath` (`components/ui` ไม่เรียก action เอง รับ callback เป็น prop)
4. **`use-cases.ts` + `ports.ts`** — business flow ของโดเมน พึ่งแค่ port (interface) และ `model.ts`; ไม่รู้จัก Prisma, Next, next-auth
5. **`model.ts` + pure helpers** — type และกฎล้วน (`nextSetNumber`, `assertCanFinish`, `moveWithin`, `planGoalReplacement`, `overviewFromSessionDays`, …)
6. **`prisma-adapter.ts`** — implement port: query, transaction, map row → domain type, **scope ทุก method ด้วย `user_id`** (ไม่มี RLS)
7. **`lib/composition.ts` / `lib/db.ts`** — composition root ไฟล์เดียวที่ประกอบ adapter กับ `prisma`; `lib/db.ts` สร้าง client (`auth.ts` ใช้ `prisma` ด้วยสำหรับ Auth.js adapter)

## 2. โมดูลโดเมนใน `lib/`

```mermaid
flowchart TD
  sessions["sessions<br/><small>logging, history read model</small>"]
  routines["routines"]
  exercises["exercises<br/><small>catalog, weight steps, TrainingLog</small>"]
  body["body<br/><small>scans, goals, TrainingVolume</small>"]
  dashboard["dashboard<br/><small>read model</small>"]
  insights["insights<br/><small>read model</small>"]
  profiles["profiles<br/><small>+ referral code</small>"]
  backup["backup<br/><small>import_backup SQL</small>"]
  progression["insights/progression<br/><small>pure</small>"]
  pure["date · pr · validation · ordering<br/><small>pure helpers</small>"]

  sessions -. adapter delegates .-> routines
  sessions -. adapter delegates .-> exercises
  routines -. adapter delegates .-> exercises
  dashboard -. adapter delegates .-> sessions
  sessions --> progression
  exercises --> progression
  sessions & routines & exercises & body & dashboard & insights & backup --> pure

  classDef app fill:#E1F5EE,stroke:#0F6E56,color:#085041
  classDef leaf fill:#F1EFE8,stroke:#5F5E5A,color:#444441
  class sessions,routines,exercises,body,dashboard,insights,profiles,backup app
  class progression,pure leaf
```

- **เส้นประ = ข้ามโดเมนผ่าน adapter เท่านั้น:** port ที่โดเมนหนึ่งต้องการจากอีกโดเมน (เช่น `ExerciseCatalog`, `RoutineTemplates`, `WeightStepReader` ของ sessions; `sessionPrs` ของ dashboard) implement ใน `prisma-adapter.ts` ของผู้ใช้ โดยเรียก **use case** ของโดเมนเจ้าของด้วย `make<X>Deps(db)` — use case ไม่ import โดเมนอื่นเลย (lint บังคับ)
- **เส้นทึบ = import ของ pure module:** `lib/insights/progression.ts` (target ครั้งถัดไป, weight step) ใช้ร่วมกันโดย sessions และ exercises; type ของ port อาจอ้าง type จาก `model.ts` ของโดเมนอื่นได้ (เช่น dashboard ใช้ `SessionPr`)
- **ไม่มี import วน** และทุกเส้นไปจบที่ helper ล้วน (`date`, `pr`, `validation`, `ordering`)
- **read side แบบ CQRS-lite:** `SessionReadModel`, `DashboardReadModel`, `InsightsReadModel`, `TrainingLog`, `TrainingVolume` คืน view shape ที่หน้าใช้ตรงๆ เป็น SQL ล้วนจึงไม่มี fake; isolation พิสูจน์ใน DB test

## จุดที่ควรรู้

- **`lib/dashboard/current.ts`** (`getInProgressSessions`) เป็นโมดูลเดียวใน `lib/` (นอก actions) ที่ import `lib/session`: ห่อด้วย `cache()` ให้ layout กับ dashboard ใช้ query เดียวกันต่อ render แล้วเรียก use case `listInProgressSessions` — แยกจาก use case เพื่อไม่ให้ test ต้องโหลด next-auth
- **`lib/*/testing/`** (fake, `db-fixtures.ts` ที่เป็น API `*ForUser` เดิม, `fixtures.ts`) ใช้ได้แค่ใน test — lint ห้ามโค้ดแอป import
- **`i18n` → `lib/validation`** (เพื่อ `VALIDATION_KEYS`) และ `lib/date` → `i18n/config` (ค่า `TIME_ZONE`) เป็นจุดเดียวที่ `lib` กับ `i18n` อ้างกัน; ใน `lib/` ไม่มีไฟล์ไหน import `next-intl`
