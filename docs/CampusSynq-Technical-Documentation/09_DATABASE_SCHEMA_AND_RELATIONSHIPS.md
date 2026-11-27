# Campus Synq — Database Schema and Relationships
## 09_DATABASE_SCHEMA_AND_RELATIONSHIPS.md

---

### 1. Database Tier Overview

Campus Synq uses **MongoDB** as its primary persistence engine, managed via the **Mongoose ODM** (v8.9.5). The data model consists of **15 collections** designed to enforce relational integrity, prevent double-bookings through compound indexes, and enable high-speed queries for timetable generation and real-time live monitoring.

The database runs under the logical database name `CSV2` (e.g., `mongodb://127.0.0.1:27017/CSV2` or cloud MongoDB Atlas cluster).

---

### 2. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    Semester ||--o{ ClassSection : "contains"
    Semester ||--o{ Subject : "curriculum"
    Semester ||--o{ FacultyAssignment : "scopes"
    Semester ||--o{ TimetableEntry : "schedules"
    Semester ||--o{ ClassTimingConfig : "applies"

    ClassSection ||--o{ FacultyAssignment : "allocated to"
    ClassSection ||--o{ TimetableEntry : "attends"

    Subject ||--o{ FacultyAssignment : "taught in"
    Subject ||--o{ TimetableEntry : "instructed"

    Faculty ||--o{ FacultyAssignment : "assigned to"
    Faculty ||--o{ TimetableEntry : "teaches"
    Faculty ||--o{ Substitution : "original / substitute"

    Period ||--o{ TimetableEntry : "time slot"
    Period ||--o{ Substitution : "time slot"

    Classroom ||--o{ TimetableEntry : "venue (Theory)"
    Lab ||--o{ TimetableEntry : "venue (Practical)"
    Auditorium ||--o{ TimetableEntry : "venue (Events)"

    TimetableEntry ||--o{ Substitution : "modified by"

    ExcelTimetableJob ||--o{ TimetableGenerationSession : "initiates"
    TimetableGenerationSession ||--o{ TimetableEntry : "publishes to"
```

---

### 3. Detailed Collection Schemas

---

#### 1. `admins` (`Admin.js`)
Stores administrative personnel and department directors.
- **Paths**:
  - `fullName` (String, required, trim)
  - `email` (String, required, unique, lowercase, trim)
  - `password` (String, required, minlength: 6, hashed with bcrypt)
  - `role` (String, enum: `['ADMIN', 'DEAN']`, default: `'ADMIN'`)
  - `department` (String, default: `'Computer Science'`)
  - `status` (String, enum: `['ACTIVE', 'INACTIVE']`, default: `'ACTIVE'`)
  - `lastLogin` (Date)
- **Indexes**:
  - `{ email: 1 }` (unique)

---

#### 2. `semesters` (`Semester.js`)
Defines institutional academic periods and terms.
- **Paths**:
  - `name` (String, required, trim, e.g., `'Semester 1'`, `'EVEN SEM 2025-26'`)
  - `academicYear` (String, required, trim, e.g., `'2025-2026'`)
  - `status` (String, enum: `['ACTIVE', 'INACTIVE']`, default: `'ACTIVE'`)
- **Indexes**:
  - `{ name: 1, academicYear: 1 }` (unique compound)

---

#### 3. `classSections` (`ClassSection.js`)
Class cohorts or batch divisions within a semester.
- **Paths**:
  - `name` (String, required, trim, e.g., `'MCA A'`, `'MSc CS'`)
  - `semester` (ObjectId, ref: `'Semester'`, required)
  - `status` (String, enum: `['ACTIVE', 'INACTIVE']`, default: `'ACTIVE'`)
- **Indexes**:
  - `{ name: 1, semester: 1 }` (unique compound)

---

#### 4. `subjects` (`Subject.js`)
Courses offered within an academic curriculum.
- **Paths**:
  - `name` (String, required, trim)
  - `code` (String, required, unique, uppercase, trim)
  - `semester` (ObjectId, ref: `'Semester'`, required)
  - `credits` (Number, required, min: 1, max: 10, default: 3)
  - `subjectType` (String, enum: `['Theory', 'Practical', 'Lab']`, default: `'Theory'`)
  - `requiredVenueType` (String, enum: `['Classroom', 'Lab', 'Auditorium']`, default: `'Classroom'`)
  - `weeklySessions` (Number, default: 3)
  - `sessionDurationMinutes` (Number, default: 50)
  - `periodsPerSession` (Number, default: 1)
  - `status` (String, enum: `['ACTIVE', 'INACTIVE']`, default: `'ACTIVE'`)
- **Indexes**:
  - `{ code: 1 }` (unique)

---

#### 5. `faculties` (`Faculty.js`)
Academic instructors, professors, and teaching fellows.
- **Paths**:
  - `fullName` (String, required, trim)
  - `facultyId` (String, required, unique, trim, uppercase)
  - `personalEmail` (String, required, unique, lowercase, trim)
  - `officialEmail` (String, required, unique, lowercase, trim)
  - `phone` (String, trim)
  - `department` (String, default: `'Computer Science'`)
  - `designation` (String, required, trim)
  - `password` (String, required, minlength: 6, hashed with bcrypt)
  - `role` (String, enum: `['FACULTY', 'HOD_FACULTY']`, default: `'FACULTY'`)
  - `assignedSubjects` ([ObjectId], ref: `'Subject'`)
  - `assignedSections` ([ObjectId], ref: `'ClassSection'`)
  - `status` (String, enum: `['ACTIVE', 'INACTIVE']`, default: `'ACTIVE'`)
- **Indexes**:
  - `{ facultyId: 1 }` (unique)
  - `{ personalEmail: 1 }` (unique)
  - `{ officialEmail: 1 }` (unique)

---

#### 6. `facultyAssignments` (`FacultyAssignment.js`)
Formal academic teaching allocations connecting faculty, subjects, and class sections.
- **Paths**:
  - `faculty` (ObjectId, ref: `'Faculty'`, optional for unmapped short codes)
  - `facultyCode` (String, trim, uppercase, e.g., `'AY'`, `'LI'`, `'MATHS/STAT'`)
  - `subject` (ObjectId, ref: `'Subject'`, required)
  - `semester` (ObjectId, ref: `'Semester'`, required)
  - `section` (ObjectId, ref: `'ClassSection'`, required)
  - `credits` (Number, default: 3)
  - `subjectType` (String, enum: `['Theory', 'Practical', 'Lab']`, default: `'Theory'`)
  - `requiredVenueType` (String, enum: `['Classroom', 'Lab', 'Auditorium']`, default: `'Classroom'`)
  - `weeklySessions` (Number, default: 3)
  - `isCombinedClass` (Boolean, default: false)
  - `combinedSections` ([ObjectId], ref: `'ClassSection'`)
  - `schedulingRestrictions`:
    - `maxSessionsPerDay` (Number, default: 2)
    - `preferredDays` ([String])
    - `consecutivePeriodsAllowed` (Boolean, default: true)
  - `status` (String, enum: `['ACTIVE', 'INACTIVE']`, default: `'ACTIVE'`)
- **Indexes**:
  - `{ subject: 1, section: 1, semester: 1, faculty: 1, facultyCode: 1 }` (unique compound)
  - `{ faculty: 1, status: 1 }`
  - `{ semester: 1, section: 1, status: 1 }`

---

#### 7. `classrooms` (`Classroom.js`), `labs` (`Lab.js`), `auditoriums` (`Auditorium.js`)
Venues where instructional lectures and practical sessions occur.
- **Classroom**: `{ roomNumber (unique), capacity, status }`
- **Lab**: `{ labName, labNumber (unique), capacity, status }`
- **Auditorium**: `{ auditoriumName, auditoriumNumber (unique), capacity, status }`

---

#### 8. `periods` (`Period.js`)
Standardized bell schedule time intervals.
- **Paths**:
  - `periodNumber` (String, required, unique, e.g., `'P1'`, `'P2'`)
  - `startTime` (String, required, e.g., `'09:00 AM'`)
  - `endTime` (String, required, e.g., `'09:50 AM'`)
  - `order` (Number, required, e.g., `1, 2, ... 7`)
  - `status` (String, enum: `['ACTIVE', 'INACTIVE']`, default: `'ACTIVE'`)
- **Indexes**:
  - `{ periodNumber: 1 }` (unique)

---

#### 9. `classTimingConfigs` (`ClassTimingConfig.js`)
Semester and section-specific bell schedule window configuration.
- **Paths**:
  - `academicYear` (String, required)
  - `semester` (ObjectId, ref: `'Semester'`, required)
  - `section` (ObjectId, ref: `'ClassSection'`, default: null)
  - `startPeriod` (ObjectId, ref: `'Period'`, required)
  - `endPeriod` (ObjectId, ref: `'Period'`, required)
  - `yearGroup` (String, enum: `['FIRST_YEAR', 'SECOND_YEAR', 'CUSTOM']`, default: `'FIRST_YEAR'`)
  - `workingDays` ([String], default: `['Monday', ..., 'Saturday']`)
  - `periodDurationMinutes` (Number, default: 50)
  - `labContinuousMinutes` (Number, default: 100)
- **Indexes**:
  - `{ semester: 1, section: 1 }` (unique compound)

---

#### 10. `timetableEntries` (`TimetableEntry.js`)
The authoritative, published academic timetable records accessed by all user portals.
- **Paths**:
  - `day` (String, required, enum: `['Monday', ..., 'Sunday']`)
  - `period` (ObjectId, ref: `'Period'`, required)
  - `semester` (ObjectId, ref: `'Semester'`, required)
  - `section` (ObjectId, ref: `'ClassSection'`, required)
  - `subject` (ObjectId, ref: `'Subject'`, required)
  - `faculty` (ObjectId, ref: `'Faculty'`, optional)
  - `facultyCode` (String, default: `''`)
  - `academicYear` (String, default: `'2025-2026'`)
  - `roomType` (String, enum: `['Classroom', 'Lab', 'Auditorium']`, required)
  - `roomId` (ObjectId, required)
  - `roomDetails`:
    - `roomNumber` (String, required)
    - `name` (String)
    - `capacity` (Number)
  - `isCombinedClass` (Boolean, default: false)
  - `combinedSections` ([ObjectId], ref: `'ClassSection'`)
  - `isSubstituted` (Boolean, default: false)
  - `substituteFaculty` (ObjectId, ref: `'Faculty'`)
  - `status` (String, enum: `['ACTIVE', 'INACTIVE', 'CANCELLED']`, default: `'ACTIVE'`)
- **Compound Zero-Collision Indexes**:
  - `{ day: 1, period: 1, faculty: 1 }`
  - `{ day: 1, period: 1, substituteFaculty: 1 }`
  - `{ day: 1, period: 1, roomId: 1 }`
  - `{ day: 1, period: 1, section: 1 }`

---

#### 11. `excelTimetableJobs` (`ExcelTimetableJob.js`)
Maintains the full lifecycle of an uploaded Excel workbook, from raw parsed rows to generated class cards.
- **Paths**:
  - `filename` (String, required)
  - `worksheets` ([String])
  - `status` (String, enum: `['PARSED', 'GENERATED', 'DRAFT_SAVED', 'PUBLISHED', 'FAILED']`)
  - `stats`: `{ totalRows, validRows, invalidRows, matchedRows, unmatchedRows, classesCount }`
  - `rows` ([Mixed]): Array of extracted and matched row objects.
  - `classCards` ([Mixed]): Summary cards per class section with status and conflict counts.
  - `conflictReport` (Mixed): Detailed conflict breakdown (faculty, room, section).
  - `sessionIds` ([ObjectId], ref: `'TimetableGenerationSession'`)
  - `academicYear` (String, default: `'2025-2026'`)
  - `detectedPreset` (String, default: `'STANDARD'`)
- **Indexes**:
  - `{ createdAt: -1 }`
  - `{ status: 1, createdAt: -1 }`

---

#### 12. `timetableGenerationSessions` (`TimetableGenerationSession.js`)
Manages draft schedule state during multi-class generation prior to publishing.
- **Paths**:
  - `academicYear` (String, required)
  - `semester` (ObjectId, ref: `'Semester'`, required)
  - `sectionsQueue` ([Mixed]): Progress status of each section in the generation batch.
  - `savedTimetables` ([Mixed]): Array of saved section timetable drafts with entry objects.
  - `status` (String, enum: `['IN_PROGRESS', 'SAVED', 'PUBLISHED', 'ABANDONED']`)
  - `publicationAudit`: `{ totalSectionsPublished, totalEntriesPublished, publishedByRole }`
- **Indexes**:
  - `{ semester: 1, status: 1 }`
  - `{ academicYear: 1, status: 1 }`

---

#### 13. `substitutions` (`Substitution.js`)
Tracks instructor absence and substitute teacher assignments.
- **Paths**:
  - `timetableEntry` (ObjectId, ref: `'TimetableEntry'`, required)
  - `day` (String, required)
  - `date` (Date, required)
  - `period` (ObjectId, ref: `'Period'`, required)
  - `originalFaculty` (ObjectId, ref: `'Faculty'`, required)
  - `substituteFaculty` (ObjectId, ref: `'Faculty'`, required)
  - `subject` (ObjectId, ref: `'Subject'`, required)
  - `section` (ObjectId, ref: `'ClassSection'`, required)
  - `reason` (String, default: `'Faculty unavailable'`)
  - `status` (String, enum: `['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']`, default: `'APPROVED'`)
- **Indexes**:
  - `{ day: 1, period: 1, substituteFaculty: 1 }`
  - `{ timetableEntry: 1, date: 1 }`

---

### 4. Database Connection Lifecycle & Monitoring (`backend/src/config/db.js`)

The database connection is initialized at application startup and maintained through automated lifecycle listeners:

```javascript
// Connection options ensuring production reliability:
const connectDB = async () => {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/CSV2';
  
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000,
    maxPoolSize: 50,
    minPoolSize: 10
  });
};

// Lifecycle Event Observers:
mongoose.connection.on('connected', () => console.log('[MongoDB Lifecycle]: Connected.'));
mongoose.connection.on('disconnected', () => console.warn('[MongoDB Lifecycle]: Disconnected.'));
mongoose.connection.on('error', (err) => console.error('[MongoDB Lifecycle]: Error:', err));
```

