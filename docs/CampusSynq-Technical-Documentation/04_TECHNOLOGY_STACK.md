# Campus Synq — Technology Stack Analysis
## 04_TECHNOLOGY_STACK.md

---

### 1. Technology Stack Architecture

**Campus Synq** is built on the modern, decoupled **MERN**-derived stack (MongoDB, Express.js, React, Node.js) with native ES module compilation on the frontend and CommonJS on the backend. Every dependency in the codebase was deliberately chosen to minimize external bloat while providing maximum performance, security, and institutional scalability.

```mermaid
graph TD
    subgraph FRONTEND["Frontend Stack (Client)"]
        F1["React 18.3.1"] --- F2["Vite 6.0.1"]
        F1 --- F3["React Router DOM 6.28.0"]
        F1 --- F4["Lucide React 0.468.0"]
        F1 --- F5["React Context API"]
        F1 --- F6["Custom CSS3 Variables & Print CSS"]
    end

    subgraph PROTOCOL["Communication Protocol"]
        P1["RESTful JSON over HTTP/1.1 & HTTP/2"]
        P2["Server-Sent Events (SSE) Streaming"]
        P3["Bearer JWT Authorization"]
    end

    subgraph BACKEND["Backend Stack (Server)"]
        B1["Node.js (v20+) Runtime"] --- B2["Express.js 4.21.2"]
        B2 --- B3["Mongoose 8.9.5 ODM"]
        B2 --- B4["jsonwebtoken 9.0.2 & bcryptjs 2.4.3"]
        B2 --- B5["SheetJS xlsx 0.18.5"]
        B2 --- B6["PDFKit 0.20.2"]
        B2 --- B7["Multer 2.5.0"]
    end

    subgraph DATABASE["Database Tier"]
        D1["MongoDB 7.0+ (Local CSV2 / MongoDB Atlas Cluster)"]
    end

    FRONTEND <==> PROTOCOL <==> BACKEND <==> DATABASE
```

---

### 2. Frontend Technology Stack

| Technology | Version | Purpose in Campus Synq | Key Source File References |
|---|---|---|---|
| **React** | `18.3.1` | Core UI component framework; declarative component hierarchy, hooks (`useState`, `useEffect`, `useCallback`, `useMemo`). | `frontend/src/App.jsx`, all pages |
| **ReactDOM** | `18.3.1` | DOM renderer for React web application. | `frontend/src/main.jsx` |
| **Vite** | `6.0.1` | Lightning-fast development server, hot module replacement (HMR), Rollup-based production bundler. | `frontend/vite.config.js`, `package.json` |
| **@vitejs/plugin-react**| `4.3.4` | Vite plugin providing Fast Refresh and JSX transformation. | `frontend/vite.config.js` |
| **React Router DOM** | `6.28.0` | Client-side routing, protected route wrappers, dynamic parameter parsing, and role redirects. | `frontend/src/App.jsx`, `ProtectedRoute.jsx` |
| **Lucide React** | `0.468.0` | Modern, consistent vector iconography (over 40 icons used across dashboards and tables). | `frontend/src/components/layout/` |
| **Custom CSS3 Design System** | Native CSS | Tailored purple theme (`#5b21b6`, `#7c3aed`), dark/light mode variables, responsive flex/grid layouts. | `frontend/src/index.css`, `dean.css`, `faculty.css` |
| **Native Fetch Client** | Web API | Zero-dependency HTTP wrapper with automatic Bearer token injection, request correlation, and error parsing. | `frontend/src/api/client.js` |

#### Frontend State Management Strategy
Rather than importing heavyweight external state management libraries (such as Redux or MobX), Campus Synq leverages React's native Context API:
- **`AuthContext.jsx`**: Manages authentication state, user profile, JWT storage in `localStorage`, role flags (`isAdmin`, `isDean`, `isFaculty`), and login/logout lifecycles.
- **`ThemeContext.jsx`**: Handles theme preferences (light/dark) persisted in browser storage.
- **`ToastContext.jsx`**: Global notification queue providing non-intrusive feedback for success, error, and warning events.
- **`useRealtimeEvents.js`**: Custom hook maintaining Server-Sent Events (SSE) connections to `/api/v1/dean/events` and `/api/v1/faculty/events`.

---

### 3. Backend Technology Stack

| Technology | Version | Purpose in Campus Synq | Key Source File References |
|---|---|---|---|
| **Node.js** | `>=20.0.0` | Asynchronous, event-driven JavaScript server runtime. | `backend/src/server.js`, `run.js` |
| **Express.js** | `4.21.2` | Minimalist web application framework for REST routing, middleware chaining, and HTTP request handling. | `backend/src/app.js`, `backend/src/routes/` |
| **Mongoose** | `8.9.5` | Object Data Modeling (ODM) library for MongoDB; enforces strict schemas, validation, middleware hooks, and compound indexes. | `backend/src/config/db.js`, `backend/src/models/` |
| **jsonwebtoken (JWT)** | `9.0.2` | Cryptographic issuance and verification of stateless authentication tokens signed with HMAC-SHA256. | `backend/src/utils/jwt.js`, `authMiddleware.js` |
| **bcryptjs** | `2.4.3` | Pure JavaScript implementation of the bcrypt password hashing algorithm with salt factor 10. | `backend/src/controllers/authController.js` |
| **SheetJS (xlsx)** | `0.18.5` | High-performance workbook parsing and generation; extracts cell formulas, values, and merged header structures. | `backend/src/services/excelTimetableParser.js` |
| **PDFKit** | `0.20.2` | Programmatic vector PDF document generation; streams high-resolution A4 landscape timetables to the client. | `backend/src/controllers/facultyPortalController.js` |
| **Multer** | `2.5.0` | Multipart form-data middleware for streaming uploaded Excel files directly into memory buffers. | `backend/src/routes/excelTimetableRoutes.js` |
| **CORS** | `2.8.5` | Cross-Origin Resource Sharing middleware configured with dynamic origin validation. | `backend/src/app.js` |
| **Morgan** | `1.10.0` | HTTP request logger formatted for development and production observability. | `backend/src/app.js` |
| **dotenv** | `16.4.7` | Environment variable loader from local `.env` files into `process.env`. | `backend/src/config/env.js` |
| **Nodemailer** | `10.0.14` | Institutional SMTP mailer for sending initial faculty credentials and password resets. | `backend/src/services/emailService.js` |
| **Express-Validator** | `7.2.1` | Declarative request payload validation and sanitization middleware. | `backend/src/validators/` |

---

### 4. Database Engine and Storage Tier

- **Database Engine**: MongoDB Community Edition (v7.0+) or MongoDB Atlas Multi-Region Cloud Cluster.
- **Default Database Identifier**: `CSV2` (`mongodb://127.0.0.1:27017/CSV2`).
- **Connection Architecture**: Managed connection pool via Mongoose with auto-reconnect, keep-alive timers, and graceful shutdown listeners (`backend/src/config/db.js`).
- **Data Integrity Model**: Enforced at schema level via:
  - Required fields and enumeration bounds.
  - Compound unique indexes (e.g., `{ name: 1, semester: 1 }` on ClassSection, `{ code: 1 }` on Subject).
  - Relational integrity via Mongoose `ObjectId` references and `ref` populations.
  - Multi-session transaction capability for timetable publishing.

---

### 5. Complete Dependency Inventory

#### Backend Production Dependencies (`backend/package.json`)
```json
{
  "bcryptjs": "^2.4.3",
  "cors": "^2.8.5",
  "dotenv": "^16.4.7",
  "express": "^4.21.2",
  "express-validator": "^7.2.1",
  "jsonwebtoken": "^9.0.2",
  "mongoose": "^8.9.5",
  "morgan": "^1.10.0",
  "multer": "^2.5.0",
  "nodemailer": "^10.0.14",
  "pdfkit": "^0.20.2",
  "xlsx": "^0.18.5"
}
```

#### Backend Development Dependencies (`backend/package.json`)
```json
{
  "nodemon": "^3.1.9",
  "supertest": "^7.0.0"
}
```

#### Frontend Dependencies (`frontend/package.json`)
```json
{
  "dependencies": {
    "lucide-react": "^0.468.0",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "react-router-dom": "^6.28.0"
  },
  "devDependencies": {
    "@vitejs/plugin-react": "^4.3.4",
    "vite": "^6.0.1"
  }
}
```

#### Root Dependencies (`package.json`)
```json
{
  "devDependencies": {
    "playwright-core": "^1.64.0"
  }
}
```

---

### 6. Rationale for Architectural Selections

1. **Why PDFKit over Client-Side Canvas Renderers (html2canvas / jsPDF)**:
   - Client-side canvas screenshotting creates blurry, low-resolution raster images that cannot be cleanly searched, selected, or professionally printed.
   - `pdfkit` executes on the server using verified vector geometry and TrueType fonts, generating razor-sharp, authentic, lightweight A4 PDFs with verified institutional headers and verification footers in milliseconds.

2. **Why Native Node Test Runner (`node --test`) over Jest**:
   - `node:test` has zero external dependencies, requires no Babel or transpilation overhead, boots instantly, and executes the entire 35-test master suite in ~5 seconds.
   - Avoids version mismatches and complex configuration files.

3. **Why SheetJS (xlsx)**:
   - SheetJS provides low-level binary access to raw Excel XML streams, allowing Campus Synq to inspect merged cell ranges (`!merges`), read underlying formula strings, and distinguish genuine numeric workload values from calculation errors.

