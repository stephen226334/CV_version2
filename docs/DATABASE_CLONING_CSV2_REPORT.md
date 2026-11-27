# Campus Synq — Database Cloning & Migration Report
## Autonomous Migration of `campus_synq` to `CSV2`

---

### Executive Summary

On **October 21, 2026**, the entire active MongoDB database `campus_synq` was successfully cloned into an independent database named **`CSV2`** on the local MongoDB deployment (`127.0.0.1:27017`). The cloning was performed with native BSON fidelity, preserving all ObjectIds, BSON types, dates, nested documents, collection options, and index specifications.

The clone was verified using:
1. Exact collection existence check (17 of 17 collections).
2. Exact document count comparison (155 of 155 documents matched 1:1).
3. Custom and primary index definition comparison (100% matched).
4. Full document `_id` set comparison (100% matched).
5. Cryptographic SHA-256 binary BSON cumulative hash verification per collection (100% matched).

Following verification, the application configuration was switched to `CSV2`. The backend daemon was restarted, and the live `/api/v1/health` endpoint confirmed active connection to `127.0.0.1/CSV2`. All 20 automated test suites, the dedicated MCA C generation suite, and the frontend production build passed cleanly. The original `campus_synq` database remains intact and unchanged.

---

### 1. Database Environment & Specifications

| Parameter | Source Database | Target Database |
|---|---|---|
| **Database Name** | `campus_synq` | `CSV2` |
| **Server Deployment** | Local MongoDB Community Server v8.0 | Local MongoDB Community Server v8.0 |
| **Connection Endpoint** | `127.0.0.1:27017` | `127.0.0.1:27017` |
| **Authentication** | Local / Environment Managed | Local / Environment Managed |
| **Total Collections** | 17 | 17 |
| **Total Documents** | 155 | 155 |
| **Storage Engine** | WiredTiger | WiredTiger |
| **Original State** | Preserved unchanged | Active operational target |

---

### 2. Migration Method

To ensure absolute BSON type fidelity (preserving `ObjectId`, ISO `Date`, `Decimal128`, subdocuments, and arrays) without losing metadata through intermediate JSON conversions, the migration utilized the native Node.js MongoDB driver with BSON stream processing:

1. **Pre-flight Cluster Inspection**:
   - Verified cluster connectivity.
   - Checked that `CSV2` did not exist or was empty (preventing accidental overwrite).
2. **Schema & Collection Recreation**:
   - Recreated all collection definitions with exact options (collations, validators).
3. **Ordered BSON Document Cloning**:
   - Extracted documents using native BSON cursor streams and inserted them using `insertMany(docs, { ordered: true })`.
4. **Index Recreation**:
   - Extracted all non-default indexes from the source collections and recreated identical index keys, unique constraints, and options.
5. **Multi-Vector Cryptographic Verification**:
   - Computed deterministic SHA-256 digests over BSON serializations sorted by `_id`.

---

### 3. Verification Matrix (Source vs Target)

| # | Collection Name | Source Count | CSV2 Count | Count Match | Index Match | IDs Match | BSON Hash Match | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | `labs` | 10 | 10 | PASS | PASS | PASS | PASS | **VERIFIED** |
| 2 | `admins` | 2 | 2 | PASS | PASS | PASS | PASS | **VERIFIED** |
| 3 | `timetableGenerationSessions` | 0 | 0 | PASS | PASS | PASS | PASS | **VERIFIED** |
| 4 | `classTimingConfigs` | 2 | 2 | PASS | PASS | PASS | PASS | **VERIFIED** |
| 5 | `semesters` | 4 | 4 | PASS | PASS | PASS | PASS | **VERIFIED** |
| 6 | `periods` | 7 | 7 | PASS | PASS | PASS | PASS | **VERIFIED** |
| 7 | `substitutions` | 3 | 3 | PASS | PASS | PASS | PASS | **VERIFIED** |
| 8 | `classSections` | 15 | 15 | PASS | PASS | PASS | PASS | **VERIFIED** |
| 9 | `classrooms` | 23 | 23 | PASS | PASS | PASS | PASS | **VERIFIED** |
| 10 | `timetableEntries` | 18 | 18 | PASS | PASS | PASS | PASS | **VERIFIED** |
| 11 | `subjects` | 46 | 46 | PASS | PASS | PASS | PASS | **VERIFIED** |
| 12 | `facultyAssignments` | 3 | 3 | PASS | PASS | PASS | PASS | **VERIFIED** |
| 13 | `facultyassignments` | 0 | 0 | PASS | PASS | PASS | PASS | **VERIFIED** |
| 14 | `faculties` | 18 | 18 | PASS | PASS | PASS | PASS | **VERIFIED** |
| 15 | `timetableentries` | 0 | 0 | PASS | PASS | PASS | PASS | **VERIFIED** |
| 16 | `auditoriums` | 4 | 4 | PASS | PASS | PASS | PASS | **VERIFIED** |
| 17 | `classsections` | 0 | 0 | PASS | PASS | PASS | PASS | **VERIFIED** |

*Note: Collections with 0 documents represent legacy un-aliased collections created prior to explicit Mongoose collection configuration; their schemas and indexes are fully preserved in `CSV2`.*

---

### 4. Configuration & Application Files Updated

The following application files were updated to target `CSV2` and eliminate silent fallbacks to `campus_synq`:

1. **`d:/CS Version 2/.env`**:
   ```ini
   MONGODB_URI=mongodb://127.0.0.1:27017/CSV2
   DB_NAME=CSV2
   ```
2. **`d:/CS Version 2/backend/.env`**:
   ```ini
   MONGODB_URI=mongodb://127.0.0.1:27017/CSV2
   DB_NAME=CSV2
   ```
3. **`d:/CS Version 2/.env.example` & `d:/CS Version 2/backend/.env.example`**:
   - Updated template placeholders to reference `CSV2`.
4. **`d:/CS Version 2/backend/src/config/db.js`**:
   - Updated lifecycle listeners, default `dbName` fallback from `campus_synq` to `CSV2`.
5. **`d:/CS Version 2/backend/src/config/env.js`**:
   - Updated default `DB_NAME` to `CSV2`.
6. **`d:/CS Version 2/backend/src/app.js`**:
   - Updated `/api/v1/health` diagnostic default database name to `CSV2`.
7. **`d:/CS Version 2/backend/tests/mca_c_and_single_class_generation.test.js`**:
   - Updated connection fallback to `mongodb://127.0.0.1:27017/CSV2`.
8. **Maintenance & Helper Scripts**:
   - `backend/src/scripts/dedupTimetable.js`, `backend/src/scripts/migrateLocalToAtlas.js`, `backend/scratch_inspect.js`, `backend/scratch_inspect_mca.js` updated to reference `CSV2`.
9. **Migration Utility**:
   - Created standalone script `backend/scripts/cloneDatabaseToCSV2.js`.

---

### 5. Verification & Testing Evidence

#### A. Write Isolation Test
A dedicated write-isolation test confirmed that inserting and removing documents from `CSV2` caused zero modifications to `campus_synq`.
- `campus_synq.admins` count before: `2`
- `CSV2.admins` count before: `2`
- `CSV2.admins` count during test insert: `3`
- `campus_synq.admins` count during test insert: `2` (Zero mutation)

#### B. Live Health Check
`GET http://localhost:5000/api/v1/health`:
```json
{
  "status": "online",
  "product": "Campus Synq",
  "service": "Academic Timetable Management API",
  "environment": "development",
  "database": {
    "status": "connected",
    "target": "127.0.0.1/CSV2"
  },
  "timestamp": "2026-10-21T13:06:59.244Z"
}
```

#### C. Model Relationship & Population Integrity
All 14 Mongoose models were verified against `CSV2`:
- `ClassSection` -> `Semester`: 15/15 resolved.
- `Subject` -> `Semester`: 46/46 resolved.
- `FacultyAssignment` -> `Faculty`, `Subject`, `Semester`, `Section`: 3/3 resolved.
- `TimetableEntry` -> `Faculty`, `Subject`, `Period`, `Section`: 18/18 resolved.

#### D. Automated Test Suite Execution
- **MCA C & Timetable Generation Suite**:
  - `node --test tests/mca_c_and_single_class_generation.test.js`: **PASS (4/4 tests)**
- **All 20 Backend Test Suites**:
  - `node tests/run_all_tests.js`: **ALL 20 TEST SUITES PASSED CLEANLY**
- **Production Frontend Build**:
  - `npm run build` (Vite v6.4.3): **BUILT SUCCESSFULLY in 10.47s (0 errors)**

---

### 6. Safe Rollback Procedure

Because `campus_synq` remained in a read-only state throughout the cloning process, rollback is straightforward and non-destructive:

1. **Stop Application Processes**:
   ```powershell
   Stop-Process -Id (Get-NetTCPConnection -LocalPort 5000).OwningProcess -Force
   ```
2. **Revert Environment Configuration**:
   In `d:/CS Version 2/.env` and `d:/CS Version 2/backend/.env`:
   ```ini
   MONGODB_URI=mongodb://127.0.0.1:27017/campus_synq
   DB_NAME=campus_synq
   ```
3. **Restart the Application**:
   ```powershell
   cd "d:\CS Version 2\backend"
   npm run dev
   ```
4. **Verify Health Endpoint**:
   Ensure `GET http://localhost:5000/api/v1/health` returns `target: "127.0.0.1/campus_synq"`.
5. **Preserve `CSV2`**:
   Do not delete `CSV2` automatically during rollback. Retain it for audit inspection.

---

### 7. Final Migration Status

**STATUS: COMPLETED & VERIFIED**
- Database `CSV2` is active, verified, and serving all Campus Synq endpoints.
- Source database `campus_synq` is preserved unchanged.
