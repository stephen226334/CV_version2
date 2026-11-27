# Campus Synq — Installation and Configuration Guide
## 16_INSTALLATION_AND_CONFIGURATION.md

---

### 1. System Requirements and Prerequisites

Before installing Campus Synq, ensure your host environment meets the following specifications:

| Requirement | Recommended Version | Minimum Version | Notes |
|---|---|---|---|
| **Operating System** | Windows 10/11, macOS Sonoma/Sequoia, Ubuntu 22.04 LTS | Any modern 64-bit OS | Node.js and MongoDB supported |
| **Node.js** | `v20.18.0` (LTS) | `v20.0.0` | Required for native test runner and ES modules |
| **npm** | `v10.8.2` | `v10.0.0` | Included with Node.js |
| **MongoDB** | `v7.0.14` Community Server | `v6.0.0` | Local daemon or MongoDB Atlas cloud cluster |
| **RAM** | 8 GB | 4 GB | Sufficient for concurrent frontend & backend |
| **Disk Space** | 2 GB free space | 1 GB | Codebase, node_modules, and database storage |
| **Web Browser** | Google Chrome, Microsoft Edge, Mozilla Firefox | Modern evergreen browser | HTML5, CSS Grid, and Fetch API support |

---

### 2. Step-by-Step Installation Procedure

```mermaid
flowchart TD
    S1[1. Extract / Clone Codebase] --> S2[2. Install Backend Packages]
    S2 --> S3[3. Install Frontend Packages]
    S3 --> S4[4. Configure Environment Files]
    S4 --> S5[5. Start MongoDB Daemon]
    S5 --> S6[6. Run Test Suites to Verify Setup]
    S6 --> S7[7. Launch Master Runner (run.js)]
```

#### Step 1: Open Terminal in Project Root
Navigate to the root directory:
```bash
cd "c:\CS Version 2"
```

#### Step 2: Install Backend Dependencies
```bash
cd backend
npm install
cd ..
```

#### Step 3: Install Frontend Dependencies
```bash
cd frontend
npm install
cd ..
```

#### Step 4: Configure Environment Files
Copy the safe template into both subdirectories:
```bash
# On Windows (PowerShell):
Copy-Item .env.example backend\.env
Copy-Item .env.example frontend\.env

# On Linux / macOS (bash):
cp .env.example backend/.env
cp .env.example frontend/.env
```

---

### 3. Environment Variable Configuration Guide

#### Backend Environment Variables (`backend/.env`)

```ini
# Server Network Port
PORT=5000

# MongoDB Database Connection String
# For Local MongoDB Community Server:
MONGODB_URI=mongodb://127.0.0.1:27017/CSV2
# For MongoDB Atlas Cloud Cluster:
# MONGODB_URI=mongodb+srv://<username>:<password>@cluster0.example.mongodb.net/CSV2?retryWrites=true&w=majority

# Target Database Identifier
DB_NAME=CSV2

# JSON Web Token Cryptographic Signing Secret (Replace with 32+ character random secret)
JWT_SECRET=replace_with_strong_random_secret_at_least_32_characters

# JWT Expiration Window
JWT_EXPIRES_IN=7d

# Allowed Frontend Client Origin
CLIENT_URL=http://localhost:5173
CORS_ORIGINS=http://localhost:5173

# Node Environment Mode (development | production | test)
NODE_ENV=development

# SMTP Mailer Settings (Optional: For sending credentials to faculty)
MAIL_HOST=smtp.example.com
MAIL_PORT=587
MAIL_USER=smtp_username
MAIL_PASSWORD=smtp_password
MAIL_FROM="Campus Synq Administration <admin@campussynq.edu>"
```

#### Frontend Environment Variables (`frontend/.env`)

```ini
# Base URL for Backend API
# In local development, leave empty to use Vite proxy or specify explicitly:
VITE_API_URL=http://localhost:5000/api/v1
```

> [!WARNING]
> **Data Privacy Warning**: Never commit real database passwords, production JWT secrets, or SMTP credentials to version control. The `.env` file must always be included in `.gitignore`.

---

### 4. Database Initialization and Seeding

Campus Synq includes self-healing seed utilities that guarantee master data catalogs exist upon initial startup:

1. **Preset Catalog Seeder (`backend/src/utils/ensureOfficialPresetCatalog.js`)**:
   Automatically provisions the official Department of Computer Science (PG) catalog (semesters, MCA/MSc sections, subjects, classrooms, and computer labs) required for the official workload preset.
2. **Faculty Seeder (`backend/src/utils/seedFacultyData.js`)**:
   Seeds default institutional faculty members with initial designations.
3. **Database Migration Utility (`backend/src/scripts/migrateLocalToAtlas.js`)**:
   Transfers all collections from local MongoDB (`127.0.0.1:27017/CSV2`) to a remote MongoDB Atlas cloud cluster with schema preservation.

To run the migration utility manually:
```bash
node backend/src/scripts/migrateLocalToAtlas.js
```

---

### 5. Starting the Application

#### Option A: The Master Unified Runner (Recommended)
From the project root, run:
```bash
node run.js
```
*Alternatively, double-click `run.bat` or execute `./run.ps1` in PowerShell.*

The runner will:
1. Verify that MongoDB is accepting connections on port 27017.
2. Start the Express backend on `http://localhost:5000`.
3. Start the Vite frontend server on `http://localhost:5173`.
4. Automatically launch your default browser to `http://localhost:5173`.

#### Option B: Independent Server Execution
If you prefer running services in separate terminal windows:

- **Terminal 1 (Backend)**:
  ```bash
  cd backend
  npm run dev
  ```
- **Terminal 2 (Frontend)**:
  ```bash
  cd frontend
  npm run dev
  ```

---

### 6. Health Check and Verification

Verify that all services are online by testing the health check endpoint:

```bash
# Using curl or browser:
curl http://localhost:5000/api/v1/health
```

Expected JSON response:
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
  "timestamp": "2026-11-04T16:20:00.000Z"
}
```

---

### 7. Verification Test Execution

Before entering production, run the automated test suites:

```bash
# Run all backend test suites
npm --prefix backend test

# Run the 3 core master suites explicitly:
node --test backend/tests/advanced_timetable_constraints.test.js
node --test backend/tests/official_workload_preset_full.test.js
node --test backend/tests/excel_timetable_generator.test.js
```
*Expected: 35/35 tests passing cleanly in ~5 seconds.*

