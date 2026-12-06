# แผน refactor workout-tracker สู่ clean architecture (ทุก domain, แบ่ง phase)

> **สถานะ: เสร็จแล้วทุก phase (0–8, 2026-12-06).** เอกสารนี้เก็บไว้เป็นประวัติ — สถาปัตยกรรมปัจจุบันอยู่ที่ `docs/architecture.md`, `docs/class-diagram.md` และ `CLAUDE.md` หัวข้อ Layering; เหตุผลอยู่ที่ `docs/adr/0002-layered-architecture.md`

## Context

จาก `docs/architecture.md` และ `docs/class-diagram.md`: ชั้น domain (ฟังก์ชันล้วนใน `lib/pr`, `lib/insights/*`, `lib/body/{metrics,balance,manual}`) ดีแล้ว แต่ชั้น use case ปนกัน — `lib/*/service.ts` รวมกฎธุรกิจ + query Prisma/`$queryRaw` + parse zod ไว้ในฟังก์ชันเดียว, entity ใช้ row type ของ Prisma ตรงๆ (`Session = sessions`), page 2 หน้า query Prisma เอง, server action บางตัว orchestrate เอง, presenter (`format*`) อยู่ใน `lib/`, และ UI import ข้าม route

เป้าหมาย: ทุก domain มี 4 ชั้นตาม dependency rule (ลูกศรชี้เข้าในเสมอ) โดย **พฤติกรรมเดิมไม่เปลี่ยน** (ไม่มี migration, ไม่เปลี่ยน UI, คำตอบของ server action shape เดิม) และมี test คุมทุกชั้น

ตัดสินใจแล้วกับผู้ใช้: ครบทุก domain แบ่ง phase / สไตล์ **function + type** (ไม่มี class, ไม่มี DI container) / ทดสอบ **unit + DB + QA ใน browser** (ไม่เพิ่ม Playwright)

## สถาปัตยกรรมเป้าหมาย (ต่อ domain)

```
lib/<domain>/
  model.ts          Domain: type ของ entity/value object + กฎล้วน (ห้าม import @prisma/client, next, lib/db, lib/session)
  ports.ts          Application: type ของ repository/reader ที่ use case ต้องการ เช่น SessionRepository
  use-cases.ts      Application: fn(deps, userId, cmd) — cmd มี type แล้ว (parse zod เสร็จที่ controller)
  prisma-adapter.ts Adapter: implement ports ด้วย Prisma/$queryRaw + map row → domain type (Decimal→number, Date→string)
  testing/fake.ts   in-memory implementation ของ ports (ใช้ใน unit test เท่านั้น)
lib/composition.ts  composition root: makeDeps(prisma) รวม adapter ทุก domain (server-only)
lib/actions/*.ts    Controller: requireUserId → schema.parse(input) → use case(deps, …) → revalidatePath
app/(app)/**/page   Controller+presenter: getAuthUser → query use case → format → props
lib/format/*.ts     Presenter ล้วน: format* ที่รับ locale (ย้ายมาจาก lib/sessions/summary.ts)
```

หลักการ:
- **Port เป็น intent method ไม่ใช่ load/save aggregate ทั้งก้อน** — เช่น `nextSetNumber(sessionExerciseId)`, `insertSet(...)` เพื่อคงจำนวน query เท่าเดิม ส่วน invariant (finish ต้องมี set, `max+1`, PR = `(weight, reps)`) เป็นฟังก์ชันล้วนใน `model.ts`
- **Isolation (`user_id`) เป็นหน้าที่ของ adapter** — ทุก port method รับ `userId` และ adapter ต้องกรองเสมอ; isolation test ย้ายไปอยู่ใน contract test ของ adapter
- **Read side (dashboard/insights/history) เป็น query service** — port คืน view DTO ได้เลย ไม่ต้องผ่าน entity (CQRS-lite)
- **Strangler**: ระหว่างย้าย ฟังก์ชัน `*ForUser` เดิมเหลือเป็น wrapper บางๆ ที่เรียก use case จนกว่า caller ย้ายครบ แล้วค่อยลบใน phase นั้น — test เดิมจึงเป็น safety net ตลอดทาง
- Reuse ของเดิม: `lib/pr` (`isBetterSet`/`isNewPr`), `lib/insights/progression` (`nextTarget`, `resolveWeightStep`, `defaultWeightStep`), `lib/routines/rep-range` (`toRepRange`), `lib/sessions/serialize` (`toCompletedSession`), `lib/date` (`getTodayString`, `toDateOnlyString`), `lib/validation` (zod schemas), `lib/test-helpers` (`createTestUser`)

## Phases

แต่ละ phase = 1 PR/ชุด commit ที่ deploy ได้เอง (merge ทีละ phase), เรียงจากเสี่ยงน้อย → มาก

### Phase 0 — Guardrails (ยังไม่ย้ายโค้ด)
- บันทึก baseline: `npm test`, `npm run test:db`, `npx tsc --noEmit && npm run lint` ผ่านหมด
- เพิ่ม **ESLint boundary rules** ใน `eslint.config.mjs` (`no-restricted-imports` แยกตาม glob) ระดับ `warn` ก่อน:
  - `lib/**/model.ts`, `lib/pr.ts`, `lib/insights/{progression,analysis}.ts`, `lib/body/{metrics,balance,manual}.ts`: ห้าม `@prisma/client`, `@/lib/db`, `@/lib/session`, `next*`, `react`
  - `lib/**/use-cases.ts`, `lib/**/ports.ts`: ห้าม `@prisma/client` (ยกเว้น `import type` ชั่วคราว), `@/lib/db`, `next*`
  - `app/**`, `components/**`: ห้าม `@/lib/db` และ `@prisma/client`
  - `app/(app)/<route>/**`: ห้าม import จาก route อื่น (`../<other>/…`)
- ~~สร้าง `lib/composition.ts` และ `lib/testing/` helper กลาง~~ → เลื่อนไป Phase 2 (สร้างพร้อม adapter ตัวแรก จะได้ไม่มีโค้ดที่ไม่ถูกใช้)
- **สถานะ:** ทำแล้ว (branch `refactor/phase-0-guardrails`) — baseline: tsc ผ่าน, lint 0 error, `npm test` 186, `test:db` 115; rule เตือน 18 จุด (page 14 ไฟล์ import `@/lib/db`, import ข้าม route 4 จุด)
- เพิ่มหัวข้อ "Layering" ใน `CLAUDE.md` (โครงไฟล์ข้างบน + กฎ test list ใน package.json)

### Phase 1 — แก้จุดข้ามชั้นทั่วโค้ด (ยังไม่ทำ port)
1. **Page ไม่ query Prisma ตรง**: ย้าย query ใน `app/(app)/log/[sessionId]/page.tsx` → `getSessionForLogging(db, userId, sessionId)` ใน `lib/sessions/history.ts` (หรือ `logging.ts`); `app/(app)/exercises/[exerciseId]/page.tsx` → `getVisibleExercise(db, userId, id)` ใน `lib/exercises/service.ts`
2. **Use case แทน orchestration ใน action**: `addExerciseToSession` (`lib/actions/sessions.ts`) เรียก 4 ฟังก์ชัน → รวมเป็น `addExerciseToSessionWithContext(db, userId, sessionId, exerciseId)` ใน service ให้ action เหลือ 3 บรรทัด; ทำแบบเดียวกันกับการประกอบ `exercises[]` ใน log page (`buildLoggingExercises` เป็นฟังก์ชันล้วนที่ test ได้)
3. **Presenter ออกจาก `lib/sessions/summary.ts`**: ย้าย `formatSessionDate`, `formatShortDate`, `formatRelativeDate`, `formatMonthHeading`, `formatAxisDate`, `splitDuration` → `lib/format/dates.ts` (+ ย้ายเคส test จาก `summary.test.ts` → `lib/format/dates.test.ts`)
4. **UI coupling**: `useStartSession` → `components/sessions/useStartSession.ts`; `RoutinePreviewText` → `components/routines/`; `DeltaBadge`, `GoalProgress` → `components/body/`; `ExercisePicker` รับ `onCreateCustom` เป็น prop แทน import `createCustomExercise` เอง
5. ESLint boundary rule ของ `app/**`/`components/**` → `error` สำหรับ `@prisma/*` และการ import ข้าม route; ส่วน `@/lib/db` ใน page ยังเป็น `warn` จนกว่า domain นั้นย้ายไปใช้ `lib/composition.ts` (Phase 2–7) และเป็น `error` ใน Phase 8

- **สถานะ:** ทำแล้ว (branch `refactor/phase-1-cross-layer`) — ชื่อจริงที่ใช้: `getLoggingView` + `buildLoggingExercises` (`lib/sessions/logging.ts` / `logging-view.ts`), `addExerciseToSessionWithContext`, `getVisibleExercise`, `ExercisePicker` prop `onCreate` + `components/exercises/createExerciseOption.ts`; `splitDuration`/`sessionDurationMinutes` **คงไว้ใน `summary.ts`** (คืนตัวเลข ไม่ใช่ข้อความ); lint 0 error / 14 warning (เหลือ `@/lib/db` ใน page), `npm test` 194, `test:db` 123

### Phase 2 — Sessions (pilot เต็มรูปแบบ)
- `lib/sessions/model.ts`: `WorkoutSession`, `SessionExercise`, `SetEntry` (weightKg เป็น number), `nextSetNumber(existing)`, `assertCanFinish(exercises)` (ข้อความ error เดิมทั้ง 2 แบบ), `setIsPr(entry, prior)` (ใช้ `isNewPr`)
- `lib/sessions/ports.ts`: `SessionRepository` (findOwned, create, addExercise, removeExercise, listExercisesWithSetCounts, complete, delete, updateNotes), `SetRepository` (findOwned, maxSetNumber, insert, update, delete), `TrainingHistory` (priorPr, priorPrs, recentSessionSets, sessionPrs), `Clock` (`now()`)
- `lib/sessions/use-cases.ts`: startSession, addExercise(+context), removeExercise, logSet, updateSet, deleteSet, finishSession, discardSession, updateNotes, getLoggingView
- `lib/sessions/prisma-adapter.ts`: ย้าย query จาก `service.ts` มา + **แก้ raw SQL ให้ cast parameter** (`user_id = ${userId}::uuid`) ใน `getPriorPr`, `getPriorPrs`, `getSessionPrs` (ปิด TODO "Raw SQL that casts uuid columns to text" ส่วน sessions)
- `lib/actions/sessions.ts`: parse zod ที่นี่ แล้วเรียก use case ด้วย `deps` จาก `lib/composition.ts`
- ลบ `lib/sessions/service.ts` เมื่อ caller (actions, pages, dashboard, routines tests) ย้ายครบ; `Session = sessions` หายไป
- **สถานะ:** ทำแล้ว (branch `refactor/phase-2-sessions`) — `lib/sessions/{model,ports,use-cases,prisma-adapter}.ts`, `testing/fake.ts`, `repository.contract.ts` (13 เคส รวม isolation ทุก method, รันทั้ง fake และ Prisma), `lib/composition.ts` (`deps.sessions`); port ข้ามโดเมน (`ExerciseCatalog`, `RoutineTemplates`, `WeightStepReader`) delegate ไป service เดิมจน Phase 3–4; raw SQL cast parameter แล้ว. **ต่างจากแผน:** test เดิม 39 เคส (`service.test.ts` + `logging.test.ts`) ไม่ได้เขียนใหม่ แต่ย้ายทั้งไฟล์เป็น `use-cases.db.test.ts` (แก้แค่ import) ให้รันผ่าน use case + adapter — ครอบคลุมเท่าเดิม 100%; `service.ts` กลายเป็น `testing/db-fixtures.ts` (API `*ForUser` เดิม, test-only) ที่ test ของ 7 domain อื่นใช้ seed; domain type คง shape snake_case ของ wire เพื่อไม่ต้องแก้ client. lint 0 error / 13 warning, `npm test` 242, `test:db` 138, จำนวน query ต่อ operation เท่า baseline ทุกตัว

### Phase 3 — Routines
- `model.ts`: `Routine`, `RoutineExercise` (ใช้ `RepRange` จาก `rep-range.ts`), `nextPosition`, `moveWithin(list, id, direction)`
- ports: `RoutineRepository` (+ `assertOwned` สำหรับ startSession ของ sessions ที่ตอนนี้เรียก `getRoutineWithExercises` ข้าม domain → ให้ sessions พึ่ง port `RoutineReader` แทน)
- use cases: list/create/delete/addExercise/removeExercise/move/updateTargetSets/updateRepRange/getTargets
- **สถานะ:** ทำแล้ว (branch `refactor/phase-3-routines`) — `lib/routines/{model,ports,use-cases,prisma-adapter}.ts`, `testing/fake.ts`, `repository.contract.ts` (11 เคส รวม isolation ทุก method และ swap ที่ล้มกลางทางต้องไม่เปลี่ยนอะไร, รันทั้ง fake และ Prisma), `deps.routines`; sessions `RoutineTemplates` delegate ไป use case ของ routines แทน service; `RoutineTarget` ย้ายไป `lib/routines/model.ts`; `nextPosition` ย้ายไป `lib/ordering.ts`; หน้า `/routines`, `/routines/[id]` (`getRoutineEditorView`), `/log` เลิก import `@/lib/db`. **แก้บั๊ก:** ย้ายท่าข้าม gap หลังลบท่ากลางเคยเงียบไม่ทำอะไร (หาเพื่อนบ้านด้วย `position ± 1`) → `moveWithin` เลือกตามลำดับ และ swap อยู่ใน transaction. **ต่างจากแผน:** ไม่ได้แยก `assertOwned`/`RoutineReader` — sessions ใช้ `getRoutineExercises` (throw ถ้าไม่ใช่เจ้าของ) ผ่าน port `RoutineTemplates` เดิม; visibility ของท่าใช้ `getVisibleExercise` ที่มีอยู่แล้วแทนการเพิ่มฟังก์ชันใหม่; test เดิม 14 เคส (+1 เคส gap) ย้ายเป็น `use-cases.db.test.ts` แก้แค่ import. lint 0 error / 10 warning, `npm test` 273, `test:db` 151; จำนวน query เท่า baseline ทุก operation, move = 1 อ่าน + transaction 3 update (เดิม 2 อ่าน + 3 update ไม่มี transaction)

### Phase 4 — Exercises (+ settings, progress)
- `model.ts`: `Exercise` (visible = preset หรือของ user), `canArchive`
- ports: `ExerciseCatalog` (listVisible, findVisible, create, archive, recentIds, stats), `WeightStepStore` (get/set), `ExerciseHistory` (history, pr)
- adapter แก้ `::text` ใน `exercises/service.ts` และ `exercises/progress.ts`
- `picker.ts` คงเป็นฟังก์ชันล้วนเหมือนเดิม
- **สถานะ:** ทำแล้ว (branch `refactor/phase-4-exercises`) — `lib/exercises/{model,ports,use-cases,prisma-adapter}.ts`, `testing/fake.ts`, `repository.contract.ts` (8 เคส รวม isolation ทุก method และชื่อซ้ำแบบไม่สนตัวพิมพ์, รันทั้ง fake และ Prisma), `deps.exercises`; ports = `ExerciseRepository`, `WeightStepStore`, `TrainingLog` (read model ของ stats/recent/history/PR — ทดสอบที่ DB เท่านั้น); การประกอบ weight step เป็น `resolveWeightSteps` (pure); adapter ของ sessions และ routines delegate ไป use case ของ exercises → ไม่มี `service.ts` ในสามโดเมนนี้แล้ว; raw SQL cast parameter ครบ; หน้า `/exercises`, `/exercises/[id]` (`getExerciseProgressView`) เลิก import `@/lib/db`. **แก้บั๊ก:** id ที่ไม่ใช่ uuid บน `/exercises/[id]`, `/log/[id]`, `/history/[id]` เคยขึ้นหน้า error → `isUuid` ทำให้เป็น 404 (ใช้กับ `/routines/[id]` ด้วย). **ต่างจากแผน:** ไม่ได้ทำ `canArchive` เป็นกฎแยก — archive คือ update ที่ scope ด้วย `user_id` ใน adapter (contract พิสูจน์ว่า preset/ของคนอื่น archive ไม่ได้); test เดิม 3 ไฟล์ย้ายเป็น `use-cases.db.test.ts`, `weight-steps.db.test.ts`, `progress.db.test.ts` แก้แค่ import. lint 0 error / 8 warning, `npm test` 293, `test:db` 159; จำนวน query เท่า baseline ทุก operation

### Phase 5 — Body
- `model.ts` รวมกฎจาก `manual.ts` (`deriveManualMetrics`, duplicate/future time) + error code `BodyManualError`/`BodyImportError` (domain error เดิม)
- ports: `BodyScanRepository` (upsert by measured_at, findManual, listForUser, delete), `BodyGoalRepository`, `TrainingVolumeReader` (`countWorkingSetsByMuscleGroup` ที่ตอนนี้อยู่ใน body/service แต่ query ตาราง sets)
- adapter: Decimal→number, `scan_date` ใน TIME_ZONE (`toScanDateString`), แก้ `::text`
- zod `bodyScanInputSchema`/`parseBodyImport` อยู่ที่ controller/`schema.ts` เหมือนเดิม
- **สถานะ:** ทำแล้ว (branch `refactor/phase-5-body`) — `lib/body/{model,ports,use-cases,prisma-adapter}.ts`, `testing/fake.ts`, `repository.contract.ts` (9 เคส รวม isolation ทุก method, re-import ล้างค่าที่ไม่ได้ส่ง, เวลาซ้ำ, แก้สแกนที่ import ไม่ได้, goal ที่ไม่มีค่าตั้งต้นต้องไม่เขียนอะไร, รันทั้ง fake และ Prisma), `deps.body` (scans, goals, `TrainingVolume`, `clock`); action parse input เอง (`parseBodyImport`, `manualScanInputSchema`, `bodyGoalsInputSchema`) และคืน error code เดิม; การเขียนหลายขั้น (import, manual save, แทนที่ goals) เป็น port method เดียวที่ atomic ใน adapter และกฎ goal เป็น `planGoalReplacement` (pure) ที่ adapter เรียกใน transaction; raw SQL cast parameter แล้ว; หน้า `/body` (`getBodyOverview`), `/body/[id]` (เช็ค `isUuid` ก่อน) เลิก import `@/lib/db`, dashboard อ่าน Body card ผ่าน `deps.body`. **ต่างจากแผน:** `manual.ts` คงไว้ (schema + รายการคีย์ที่ `ManualScanSheet` ใช้) ไม่รวมเข้า `model.ts`; `BodyImportError` ไม่มีโค้ดแอป throw แล้ว (action คืน code จาก `parseBodyImport` เอง) จึงเหลือแค่ใน `testing/db-fixtures.ts`; `TrainingVolume` ทดสอบที่ DB เท่านั้น; test เดิม 18 เคสย้ายเป็น `use-cases.db.test.ts` แก้แค่ import. lint 0 error / 6 warning, `npm test` 321, `test:db` 168

### Phase 6 — Insights + Dashboard + History (read side)
- port `TrainingReadModel` (completedSessionsInWindow, routineExercises, inProgress, overviewCounts, topPrs, sessionDetail, completedList)
- use cases เป็น query: `getInsights(deps, userId, todayStr)` เรียก `buildInsights` เดิม, `getOverviewStats`, `listTopPrs`, `listCompletedSessions`, `getSessionDetail`, `getPreviousRoutineSession`
- `lib/dashboard/current.ts` คงไว้ (request-scoped `cache()`) แต่เรียก use case ผ่าน `deps`
- แก้ `::text` ใน `dashboard/service.ts`
- **สถานะ:** ทำแล้ว (branch `refactor/phase-6-read-side`) — ฝั่งอ่านเป็น query service (CQRS-lite: port คืน view DTO ที่หน้าใช้ตรงๆ) แบ่งตามเจ้าของข้อมูล: sessions ได้ port `SessionReadModel` (`deps.sessions.readModel`: inProgress, completedList, detail, previousRoutineRun) + use case `listInProgressSessions`/`listCompletedSessions`/`getSessionDetail`/`getPreviousRoutineSession`; dashboard เป็น read domain ของตัวเอง `lib/dashboard/{model,ports,use-cases,prisma-adapter}.ts` (`deps.dashboard`; กฎ streak/สัปดาห์เป็น `overviewFromSessionDays` (pure), volume ยัง query เฉพาะเมื่อสัปดาห์มี session, `sessionPrs` delegate ไป `getSessionPrs` ของ sessions); insights `lib/insights/{ports,use-cases,prisma-adapter}.ts` (`deps.insights`). type ของ history (`CompletedSession`, `InProgressSession`, `SessionDetail`, …) และ `sessionDisplayName` ย้ายไป `lib/sessions/model.ts`; ลบ `lib/dashboard/service.ts`, `lib/insights/service.ts`, `lib/sessions/history.ts`; raw SQL `::text` ตัวสุดท้าย (`topPrs`) cast parameter แล้ว (ปิด TODO); หน้า dashboard, `/history`, `/history/[id]`, `/insights` และ `lib/dashboard/current.ts` เลิก import `@/lib/db`. isolation ใหม่: `lib/dashboard/prisma-adapter.test.ts` (ทุก method) และ inProgress/detail ใน `read-model.db.test.ts`. **ต่างจากแผน:** ไม่มี `TrainingReadModel` ก้อนเดียว — แยก port ตามโดเมนเจ้าของข้อมูลเพื่อไม่ให้เกิด god-port; read model ไม่มี fake/contract (SQL ล้วน แนวเดียวกับ `TrainingLog`/`TrainingVolume`) — use case ทดสอบด้วย stub deps inline, SQL + isolation ทดสอบที่ DB; test เดิม 17 เคสย้ายเป็น `dashboard/use-cases.db.test.ts`, `insights/use-cases.db.test.ts`, `sessions/read-model.db.test.ts` แก้แค่ import + arg แรก. lint 0 error / 2 warning (layout, profile → Phase 7), `npm test` 334, `test:db` 171; จำนวน query เท่า baseline ทุก operation

### Phase 7 — Backup + Profiles + Referrals
- Backup ใช้ DB function `import_backup` → port `BackupStore` (exportUserData, importPayload) adapter เดียว; use case แค่ validate (`backupFileSchema`) + map error `BackupImportError`
- Profiles/referrals: port เล็กๆ (`ProfileReader`, `ReferralStore`); `generateReferralCode` อยู่ `model.ts`
- **สถานะ:** ทำแล้ว (branch `refactor/phase-7-backup-profiles`) — profiles: `lib/profiles/{model,ports,use-cases,prisma-adapter}.ts`, `testing/fake.ts`, `repository.contract.ts` (4 เคส รวม isolation ทุก method และ code ชนกับของคนอื่นต้องไม่เขียนอะไร, รันทั้ง fake และ Prisma), `deps.profiles` (`getProfile`, `getProfilePage` อ่านสองอย่างพร้อมกัน, `getReferralInfo`, `regenerateReferralCode` ที่ retry อยู่ใน use case — adapter คืน `collision`/`notFound` แทนการ throw); backup: `lib/backup/{model,ports,use-cases,prisma-adapter}.ts`, `deps.backup` (`BackupStore` + `clock`), action parse ด้วย `parseBackupFile` แล้วคืน code เอง, `toBackupFile` ประทับ format/version/เวลา; หน้า layout, `/profile` และ `lib/actions/backup.ts` เลิก import `@/lib/db` → ไม่มีโค้ดแอปใช้ `prisma` นอก `lib/composition.ts` และไม่มี `service.ts` เหลือ. isolation ใหม่: `lib/backup/prisma-adapter.test.ts` (export ของคนอื่นว่าง, replace ของ B ไม่แตะ A). **ต่างจากแผน:** รวม referrals เข้าโดเมน profiles (แถวเดียวกันในตาราง `profiles`) แทน port แยก `ReferralStore`; backup ไม่มี fake/contract (งานจริงอยู่ใน SQL function) — use case ทดสอบด้วย stub, SQL + isolation ที่ DB; `BackupImportError` เหลือแค่ใน `testing/db-fixtures.ts`; test เดิม 13 เคสย้ายเป็น `backup/use-cases.db.test.ts`, `profiles/use-cases.db.test.ts` แก้แค่ import, `referrals/generate.test.ts` รวมเข้า `profiles/model.test.ts`. lint 0 error / 0 warning, `npm test` 353, `test:db` 177; จำนวน query เท่า baseline ทุก operation

### Phase 8 — Cleanup
- ESLint boundary rules ทั้งหมด → `error`; ลบ wrapper ที่เหลือ
- อัปเดต `CLAUDE.md` (Architecture/Gotchas ที่อ้าง `lib/<domain>/service.ts`, `toSetRow`, `addExerciseToSessionForUser` ฯลฯ), `docs/architecture.md`, `docs/class-diagram.md`, `README.md`, `todo.md` (ปิด TODO `::text`)
- **สถานะ:** ทำแล้ว (branch `refactor/phase-8-cleanup`) — `toCompletedSession` ย้ายเข้า `lib/sessions/prisma-adapter.ts` (ลบ `serialize.ts` ที่ import `@prisma/client`), `lib/body/fixtures.ts` → `lib/body/testing/fixtures.ts`; `eslint.config.mjs` เขียนใหม่ด้วยค่าคงที่ร่วม (`NO_PRISMA`, `FRAMEWORK_IMPORTS`, `VIA_PORTS`, `UI_PATTERNS`, `PURE_FILES`, `TEST_FILES`) — ทุกบล็อกเป็น `error`, กฎใหม่: `@prisma/*` ได้แค่ใน adapter/`lib/db.ts`/`lib/composition.ts`/test, pure helper ทุกตัว (`PURE_FILES`) ห้าม import framework/DB/adapter/composition, `lib/actions/**` ห้าม `@/lib/db`/adapter, `@/lib/db` ในหน้า/คอมโพเนนต์เป็น error ใน rule id เดียวกับกฎ UI, และโค้ดแอปห้าม import `testing/` (พิสูจน์ทุกกฎด้วย `eslint --stdin`); เอกสาร `architecture.md`, `class-diagram.md` (เปลี่ยนจาก "ก่อน + แผน" เป็นสถาปัตยกรรมปัจจุบัน), `CLAUDE.md`, `README.md` และ ADR ใหม่ `docs/adr/0002-layered-architecture.md`. **ต่างจากแผน:** ไม่ได้ลบ "wrapper ที่เหลือ" — `lib/*/testing/db-fixtures.ts` (API `*ForUser` เดิม) เก็บไว้เป็น seed helper ของ DB test ตามที่ผู้ใช้ตัดสินใจ และ lint กันไม่ให้โค้ดแอป import; TODO `::text` ปิดไปแล้วใน Phase 6. lint 0 error / 0 warning, `npm test` 353, `test:db` 177; ไม่มีโค้ด query เปลี่ยน

## แนวทางการทดสอบ

### ชั้นของ test
| ชั้น | ไฟล์ | รันด้วย | สิ่งที่พิสูจน์ |
|---|---|---|---|
| Domain | `lib/<domain>/model.test.ts` | `npm test` | กฎล้วน: nextSetNumber หลังลบ set กลาง, assertCanFinish 3 กรณี, PR tie/more reps/warmup, moveWithin ขอบบน/ล่าง, deriveManualMetrics |
| Use case | `lib/<domain>/use-cases.test.ts` + `testing/fake.ts` | `npm test` | flow + การเรียก port: ownership error เมื่อ fake คืน null, logSet คืน `{ set, isPr }`, finish ใช้ `Clock.now()`, startSession snapshot ลำดับ routine |
| Adapter contract | `lib/<domain>/repository.contract.ts` (ฟังก์ชัน `describeXRepositoryContract(makeRepo)`) | fake: `npm test` / Prisma: `npm run test:db` | fake กับ Prisma ทำตัวเหมือนกัน **และ isolation**: user B อ่าน/แก้/ลบของ user A ไม่ได้ทุก method |
| Adapter-only | `lib/<domain>/prisma-adapter.test.ts` | `npm run test:db` | สิ่งที่ fake จำลองไม่ได้: unique constraint `(session_exercise_id, set_number)`, cascade delete, `exercise_prs` view, `DISTINCT ON`/ranking ของ recent sets, Decimal→number, `@db.Date`→`YYYY-MM-DD` |
| Architecture | `eslint.config.mjs` boundary rules | `npm run lint` | dependency rule ไม่ถูกละเมิด |
| E2E manual | checklist ด้านล่าง | browser (preview tools) | UI ทำงานเหมือนเดิม |

กฎ test list: ไฟล์ test ใหม่ที่ไม่ใช้ DB (`model.test.ts`, `use-cases.test.ts`, contract ที่รันกับ fake) ต้อง**เพิ่มใน `test` และ exclude ใน `test:db`** ของ `package.json`; contract ฝั่ง Prisma อยู่ในไฟล์ที่ test:db รัน (เช่น `prisma-adapter.test.ts` เรียก `describeXRepositoryContract(() => makePrismaX(prisma))`)

### Safety net ระหว่างย้าย (ทุก phase)
1. ก่อนแตะโค้ด: `npm test` + `npm run test:db` เขียว (DB test เดิม 7 ไฟล์ service รวม isolation test คือ characterization test)
2. ย้ายแบบ strangler: service เดิมเรียก use case → test เดิมต้องยังเขียวโดย**ไม่แก้ test**
3. เขียน test ชั้นใหม่ (domain → use case → contract) ให้ครอบทุกเคสของ test เดิม — map ทีละ `it(...)` (เช่น 30+ เคสใน `lib/sessions/service.test.ts`) เคสที่เป็น isolation ไปอยู่ contract, เคสที่พึ่ง SQL ไปอยู่ adapter-only
4. ย้าย caller ครบ → ลบ service + test เดิมได้ก็ต่อเมื่อทุกเคสมีคู่ในชั้นใหม่แล้ว (เช็คจาก checklist mapping ใน PR description)
5. ต่อ phase: `npx tsc --noEmit && npm run lint && npm test && DOTENV_CONFIG_PATH=.env.local npm run test:db`

### Checklist QA ใน browser (`preview_start` dev server, sign in Google บน localhost)
รันหลัง Phase 1, 2, 3, 4, 5, 6, 7 (เฉพาะหัวข้อที่ phase แตะ) — ทั้ง `th` และ `en`, light/dark, ขนาด mobile (`resize_window` mobile) และดู console ว่าไม่มี hydration error
- **Logging (Phase 1–2)**: เริ่ม freeform + จาก routine (ลำดับ exercise ตรง routine) → เพิ่ม exercise ผ่าน `+` (picker เพิ่มหลายตัวติดกัน, สร้าง custom ใน picker) → log set: PR toast ครั้งแรก, set เบากว่าไม่ขึ้น PR, reps มากกว่าที่น้ำหนักเดิมขึ้น PR, warmup ไม่ขึ้น → แก้ set / ลบ set กลางแล้ว log ใหม่ (เลข set ไม่ชน, แสดง 1..n + W) → target chip/weight step sheet → Finish: ไม่มี exercise / มี exercise ไม่มี set ต้องเจอ alert → finish สำเร็จไปหน้า `/history/[id]?finished=1` → discard workout → Resume link ใน layout หายหลัง finish/discard
- **Routines (3)**: สร้าง/ลบ routine, เพิ่ม/ลบ/ย้าย exercise, target sets, rep range, Start routine จากหน้า routines
- **Exercises (4)**: list + filter, หน้า `/exercises/[id]` (PR, e1RM chart, history), แก้ weight step, archive custom, เปิด id ของ user อื่น → 404
- **Body (5)**: import JSON (preview + replace), manual entry (เวลาซ้ำ/อนาคตถูกปฏิเสธ), แก้/ลบ manual, goals, dashboard Body card
- **Read side (6)**: dashboard (streak, week stats, weekly volume, PR grid + NEW badge, recent), `/insights`, `/history` + detail + เปรียบเทียบ session ก่อนหน้า
- **Backup (7)**: export → import merge/replace ได้ summary ถูก, ไฟล์ผิด format ได้ error ที่แปลแล้ว; Profile invite card

### เกณฑ์ผ่านของแต่ละ phase
- test ทุกชุดเขียว, lint ไม่มี error (boundary rule ของ phase นั้นเป็น `error`)
- จำนวน query ต่อหน้าไม่เพิ่ม (เทียบ Prisma query log ของ log page/dashboard ก่อน-หลัง ด้วย `log: ['query']` ชั่วคราวใน dev)
- QA checklist ของ phase ผ่าน + screenshot แนบ PR
- ไม่มี migration ใน phase ใดเลย (ถ้าต้องมี ต้องแยก PR และทำตาม expand/contract ใน CLAUDE.md)

## ไฟล์หลักที่แตะ
- `eslint.config.mjs`, `package.json` (test lists), `lib/composition.ts` (ใหม่), `CLAUDE.md`, `docs/*.md`
- `app/(app)/log/[sessionId]/page.tsx`, `app/(app)/exercises/[exerciseId]/page.tsx`, `lib/actions/*.ts`
- ต่อ domain: `lib/<domain>/{model,ports,use-cases,prisma-adapter}.ts` + `testing/fake.ts` + tests; ลบ `lib/<domain>/service.ts` เมื่อจบ phase
- `lib/sessions/summary.ts` → `lib/format/dates.ts`; ไฟล์ UI ที่ย้ายไป `components/{sessions,routines,body}/`
