# Campus Synq — Authentication and Security Documentation
## 14_AUTHENTICATION_AND_SECURITY.md

---

### 1. Security Architecture Principles

Campus Synq applies a comprehensive defense-in-depth security model designed to safeguard sensitive institutional academic data, prevent unauthorized access, mitigate web injection attacks, and protect user credentials.

```mermaid
graph TD
    subgraph INCOMING["External HTTP Request"]
        REQ["Client HTTP Request"]
    end

    subgraph DEFENSE["Security & Gateway Perimeter"]
        CORR["1. Request Correlation (X-Request-Id)"]
        HEAD["2. HTTP Security Headers & Signature Stripping"]
        CORS_FILTER["3. Strict CORS Origin Validation"]
        PAYLOAD["4. Safe Payload Limits (2MB Max)"]
        NOSQL["5. NoSQL Operator Injection Sanitizer"]
        AUTH["6. Cryptographic JWT Verification (HMAC-SHA256)"]
        RBAC["7. Role-Based Access Control (roleMiddleware)"]
        VALID["8. Declarative Input Validation (express-validator)"]
    end

    subgraph CORE["Controller Execution"]
        EXEC["Isolated Business Logic"]
    end

    REQ --> CORR --> HEAD --> CORS_FILTER --> PAYLOAD --> NOSQL --> AUTH --> RBAC --> VALID --> EXEC
```

---

### 2. Password Hashing and Credential Management

- **Hashing Algorithm**: Blowfish-based `bcrypt` cipher via the `bcryptjs` library.
- **Salt Factor**: 10 rounds of cryptographic salting.
- **Zero Plaintext Storage**: Passwords are never stored in plaintext under any circumstances.
- **Password Query Stripping**: All user queries explicitly omit the password hash (`select('-password')`) unless explicitly required for authentication verification.

```javascript
// Password verification pattern (authController.js):
const isMatch = await bcrypt.compare(password, user.password);
if (!isMatch) {
  return errorResponse(res, 'Invalid credentials.', 401);
}
```

---

### 3. JWT Authentication Lifecycle

Authentication tokens are generated using `jsonwebtoken` (v9.0.2) signed with `HS256`:

```javascript
// backend/src/utils/jwt.js
const generateToken = (payload) => {
  return jwt.sign(
    {
      userId: payload.userId,
      role: payload.role,
      email: payload.email
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
};

const verifyToken = (token) => {
  try {
    return jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return null; // Expired or invalid signature
  }
};
```

#### Token Validation Pipeline (`authMiddleware.js`):
1. Reads `Authorization: Bearer <token>` from HTTP headers.
2. Verifies cryptographic signature against `process.env.JWT_SECRET`.
3. Ensures token is within its valid time window (`iat` to `exp`).
4. Extracts `decoded.userId` and queries the database to confirm the user exists and has `status: 'ACTIVE'`.
5. Attaches sanitized user record to `req.user`.

---

### 4. Injection Mitigation & Request Sanitization

#### A. NoSQL Injection Sanitizer (`backend/src/middleware/securityMiddleware.js`)
MongoDB queries can be vulnerable to operator injection (e.g., passing `{"$gt": ""}` in place of a string). Campus Synq recursively sanitizes all incoming keys in `req.body`, `req.query`, and `req.params`:

```javascript
const sanitizeObject = (obj) => {
  if (!obj || typeof obj !== 'object') return obj;
  for (const key in obj) {
    // Strip operators starting with $ or containing dots
    if (key.startsWith('$') || key.includes('.')) {
      delete obj[key];
    } else if (typeof obj[key] === 'object') {
      sanitizeObject(obj[key]);
    }
  }
  return obj;
};
```

#### B. Safe Payload Size Limits
Express body parsers are restricted to prevent memory exhaustion Denial of Service (DoS) attacks:
- `express.json({ limit: '2mb' })`
- `express.urlencoded({ extended: true, limit: '2mb' })`
- Excel file uploads via Multer are restricted to 15MB memory buffers with explicit MIME-type validation.

---

### 5. HTTP Security Headers (`securityHeaders`)

The API gateway strips server identity banners and configures protective HTTP response headers:

| Header | Configured Value | Security Benefit |
|---|---|---|
| **`X-Powered-By`** | *Disabled (`app.disable('x-powered-by')`)* | Hides Express and Node.js software versions from network scanners. |
| **`X-Frame-Options`** | `DENY` | Prevents clickjacking attacks by blocking iframe embedding. |
| **`X-Content-Type-Options`**| `nosniff` | Prevents MIME-confusion attacks and malicious script execution. |
| **`X-XSS-Protection`** | `1; mode=block` | Enables legacy browser cross-site scripting filters. |
| **`Referrer-Policy`** | `strict-origin-when-cross-origin` | Protects institutional URL paths during outbound navigation. |

---

### 6. CORS (Cross-Origin Resource Sharing) Configuration

The CORS policy (`app.js`) validates incoming origins dynamically:
- **Development & Test**: Permits requests from local development ports (`http://localhost:*`, `http://127.0.0.1:*`) and explicit origins in `CORS_ORIGINS`.
- **Production**: Strictly restricts requests to authorized origins defined in `process.env.CLIENT_URL` and `process.env.CORS_ORIGINS`. All other origins receive an immediate CORS policy error.
- **Allowed Methods**: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`.
- **Allowed Headers**: `Content-Type`, `Authorization`, `X-Requested-With`, `X-Request-Id`.

---

### 7. Observability and Request Correlation

Every HTTP transaction is tagged with a unique request correlation identifier (`X-Request-Id`):
- Attached by the client or generated by `requestCorrelation.js` using `crypto.randomUUID()`.
- Propagated through all backend services, error logs, and response headers.
- Allows administrators to trace an error reported by a faculty member in the frontend directly to the exact backend server log entry without exposing internal stack traces to the user.

