# Campus Synq — User Roles and Permissions Documentation
## 08_USER_ROLES_AND_PERMISSIONS.md

---

### 1. Role-Based Access Control (RBAC) Architecture

Campus Synq enforces a strict, defense-in-depth Role-Based Access Control (RBAC) model across both client and server tiers. Authentication state is established via cryptographically signed JSON Web Tokens (JWT) containing the subject's identity and primary authorization role.

```mermaid
graph TD
    A[Incoming HTTP Request] --> B{authMiddleware}
    B -->|No / Invalid Token| C[401 Unauthorized]
    B -->|Valid Token| D{Account Status Active?}
    D -->|Inactive / Blocked| E[403 Forbidden: Account Disabled]
    D -->|Active| F{roleMiddleware}
    F -->|Role Not Permitted| G[403 Forbidden: Access Denied]
    F -->|Role In Allowed List| H[Execute Controller Endpoint]
```

---

### 2. User Roles Definition

| Role Key | Institutional Persona | Access Scope | Login Endpoint |
|---|---|---|---|
| **`ADMIN`** | Department Administrator / System Engineer | Full administrative authority over institutional master data, Excel timetable ingestion, CSP engine execution, draft slot editing, and live schedule publishing. | `/api/v1/auth/login` |
| **`DEAN`** | Dean of Faculty / Head of Department (Executive) | Executive departmental oversight; live active lecture monitoring; campus-wide classroom/lab directory; quick search; timetable inspection; and substitute teacher approval. | `/api/v1/dean/login` |
| **`FACULTY`** | Professor / Lecturer / Course Instructor | Access to personal daily agenda, weekly timetable matrix, one-click print styling, PDF download, and substitute request initiation. | `/api/v1/auth/login` |
| **`HOD_FACULTY`** | Head of Department with Teaching Duties | Dual-privileged persona combining full personal faculty timetable access with supervisory oversight capabilities. | `/api/v1/auth/login` |
| **`STUDENT`** | Enrolled Student (Class Section Cohort) | Modeled in database security constants; designed for read-only access to published class section timetables. *(Frontend dedicated portal in future scope).* | Planned |

---

### 3. Master RBAC Permissions Matrix

The following matrix documents the exact permissions enforced across all primary functional areas:

| Functional Capability | Admin (`ADMIN`) | Dean (`DEAN`) | Faculty (`FACULTY`) | HOD Faculty (`HOD_FACULTY`) | Student (`STUDENT`) |
|---|:---:|:---:|:---:|:---:|:---:|
| **Manage Semesters & Academic Years** | **Full (CRUD)** | Read-Only | Denied | Denied | Denied |
| **Manage Class Sections & Batches** | **Full (CRUD)** | Read-Only | Denied | Denied | Denied |
| **Manage Subject / Course Catalog** | **Full (CRUD)** | Read-Only | Denied | Denied | Denied |
| **Manage Classrooms, Labs, Halls** | **Full (CRUD)** | Read-Only | Denied | Denied | Denied |
| **Manage Faculty Profiles & Passwords** | **Full (CRUD)** | Read-Only | Denied | Denied | Denied |
| **Configure Bell Timings & Periods** | **Full (CRUD)** | Read-Only | Denied | Denied | Denied |
| **Configure Faculty Assignments** | **Full (CRUD)** | **Full (CRUD)** | Denied | Denied | Denied |
| **Upload Excel Workload Preset** | **Full** | **Full** | Denied | Denied | Denied |
| **Execute CSP Timetable Generator** | **Full** | **Full** | Denied | Denied | Denied |
| **Edit Draft Timetable Slots** | **Full** | **Full** | Denied | Denied | Denied |
| **Publish Timetables to Live DB** | **Full** | **Full** | Denied | Denied | Denied |
| **View Live Active Lectures (Dean)** | Read-Only | **Full** | Denied | Read-Only | Denied |
| **View Free Rooms (Ad-hoc Booking)**| Read-Only | **Full** | Denied | Read-Only | Denied |
| **Approve / Modify Substitutions** | Read-Only | **Full** | Denied | Denied | Denied |
| **View Personal Timetable & PDF** | Denied | Denied | **Own Profile Only** | **Own Profile Only** | Denied |
| **Request Substitute Teacher** | Denied | Denied | **Own Classes Only** | **Own Classes Only** | Denied |
| **Global Academic Smart Search** | **Allowed** | **Allowed** | **Allowed** | **Allowed** | Denied |

---

### 4. JWT Authentication Token Shape

Upon successful authentication via `/api/v1/auth/login` or `/api/v1/dean/login`, the server returns a signed JWT token containing the following verified payload:

```json
{
  "userId": "67a3f81e9b1d2c001f3a5e82",
  "role": "FACULTY",
  "email": "dr.kumar@campussynq.edu",
  "iat": 1730736900,
  "exp": 1731341700
}
```

#### Security Properties:
- **Algorithm**: HMAC-SHA256 (`HS256`).
- **Signature Secret**: `JWT_SECRET` (configured in `.env`).
- **Lifespan**: Configured via `JWT_EXPIRES_IN` (default: `7d`).
- **Stateless Verification**: The backend verifies the token signature on each request without requiring session database lookups for session validation, while verifying the user's `ACTIVE` status in MongoDB.

---

### 5. Implementation in Backend Middleware

#### A. Token Authentication Middleware (`backend/src/middleware/authMiddleware.js`)
```javascript
const authMiddleware = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return errorResponse(res, 'Authorization token missing or malformed.', 401);
  }

  const token = authHeader.split(' ')[1];
  const decoded = verifyToken(token);
  if (!decoded) {
    return errorResponse(res, 'Invalid or expired session token.', 401);
  }

  // Load user from database and verify status
  let user = await Admin.findById(decoded.userId).select('-password');
  if (!user) {
    user = await Faculty.findById(decoded.userId).select('-password');
  }

  if (!user || user.status !== 'ACTIVE') {
    return errorResponse(res, 'User account not found or deactivated.', 403);
  }

  req.user = user;
  next();
};
```

#### B. Role Authorization Middleware (`backend/src/middleware/roleMiddleware.js`)
```javascript
const roleMiddleware = (allowedRoles = []) => {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return errorResponse(
        res,
        `Access denied. Role '${req.user?.role || 'ANONYMOUS'}' is not authorized.`,
        403
      );
    }
    next();
  };
};
```

---

### 6. Frontend Route Guard (`frontend/src/components/layout/ProtectedRoute.jsx`)

On the client side, React Router DOM uses `ProtectedRoute.jsx` to intercept unauthorized route transitions before views are rendered:

```jsx
export default function ProtectedRoute({ children, allowedRoles = [] }) {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return <LoadingSkeleton message="Authenticating session..." />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles.length > 0 && !allowedRoles.includes(user?.role)) {
    // Redirect to the appropriate portal according to their actual role
    if (user.role === 'DEAN') return <Navigate to="/dean/dashboard" replace />;
    if (user.role === 'FACULTY' || user.role === 'HOD_FACULTY') return <Navigate to="/faculty/dashboard" replace />;
    if (user.role === 'ADMIN') return <Navigate to="/admin/dashboard" replace />;
    return <Navigate to="/login" replace />;
  }

  return children;
}
```

---

### 7. Strict Data Isolation in Faculty PDF Export

A critical security invariant implemented in `facultyPortalController.js` ensures that instructors can **only** export their own timetable:
```javascript
// GET /api/v1/faculty/timetable/pdf
// req.user._id is extracted strictly from the validated JWT token:
const facultyId = req.user._id;

const entries = await TimetableEntry.find({
  faculty: facultyId,
  status: 'ACTIVE'
})
  .populate('subject', 'name code')
  .populate('section', 'name')
  .populate('period', 'periodNumber startTime endTime order');
```
Attempts by external roles to access `/api/v1/faculty/timetable/pdf` are rejected by `roleMiddleware(['FACULTY', 'HOD_FACULTY'])` with `403 Forbidden`, preventing any unauthorized data exfiltration.

