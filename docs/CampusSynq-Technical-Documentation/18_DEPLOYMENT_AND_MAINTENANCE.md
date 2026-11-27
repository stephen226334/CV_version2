# Campus Synq — Deployment and Maintenance Guide
## 18_DEPLOYMENT_AND_MAINTENANCE.md

---

### 1. Production Architecture Overview

Campus Synq is designed to support multiple deployment topologies ranging from single-host Virtual Private Servers (VPS) to containerized cloud clusters.

```mermaid
graph TD
    subgraph CLIENT_TIER["Client Users"]
        U["Web Browsers (Admin, Dean, Faculty)"]
    end

    subgraph EDGE_TIER["Edge / Reverse Proxy Tier"]
        NGINX["Nginx Web Server / Cloudflare CDN\n(SSL/TLS Termination & Static Hosting)"]
    end

    subgraph APP_TIER["Application Tier (Node.js & PM2)"]
        PM2_1["Campus Synq Node API (Instance 1)"]
        PM2_2["Campus Synq Node API (Instance 2)"]
    end

    subgraph PERSISTENCE_TIER["Database Tier (MongoDB)"]
        ATLAS[("MongoDB Atlas Cloud Replica Set\n(Primary, Secondary, Arbiter)")]
    end

    U -->|HTTPS / WSS / SSE| NGINX
    NGINX -->|Serves Static React Assets| U
    NGINX -->|Reverse Proxy /api/v1| PM2_1 & PM2_2
    PM2_1 & PM2_2 -->|Mongoose Pool| ATLAS
```

---

### 2. Verified Build Procedure

To compile the production-ready frontend bundle:

```bash
# Execute frontend build from project root:
npm --prefix frontend run build
```

This compiles React JSX and CSS into minified static assets in `frontend/dist/`:
- `dist/index.html` (~1 kB)
- `dist/assets/index-*.css` (~184 kB; gzip: ~29 kB)
- `dist/assets/index-*.js` (~740 kB; gzip: ~168 kB)

---

### 3. Linux / VPS Production Deployment (PM2 & Nginx)

This section documents the recommended production deployment pattern on Ubuntu 22.04 LTS:

#### A. Backend Process Management via PM2
PM2 ensures the Node.js API server restarts automatically on crashes or server reboots:

```bash
# Install PM2 globally
npm install -g pm2

# Start backend using cluster mode across CPU cores:
cd "c:\CS Version 2\backend" # (or /var/www/campussynq/backend on Linux)
pm2 start src/server.js --name "campussynq-api" -i max

# Save PM2 process list and configure systemd startup:
pm2 save
pm2 startup
```

#### B. Nginx Reverse Proxy & Static Asset Configuration
Below is the verified Nginx configuration template for serving the frontend and proxying API/SSE requests:

```nginx
server {
    listen 80;
    server_name campussynq.institution.edu;
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl http2;
    server_name campussynq.institution.edu;

    ssl_certificate /etc/letsencrypt/live/campussynq.institution.edu/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/campussynq.institution.edu/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;

    # Root directory for compiled React static assets:
    root /var/www/campussynq/frontend/dist;
    index index.html;

    # Static frontend routing fallback:
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Reverse proxy for REST API endpoints:
    location /api/v1/ {
        proxy_pass http://127.0.0.1:5000/api/v1/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 90;
    }

    # Special proxy configuration for Server-Sent Events (SSE):
    location ~* ^/api/v1/(dean|faculty)/events {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 24h;
        chunked_transfer_encoding off;
    }
}
```

---

### 4. Containerized Deployment (Docker & Docker Compose)

For cloud orchestration (AWS ECS, Google Cloud Run, DigitalOcean App Platform), containerization can be achieved with multi-stage Dockerfiles:

#### Suggested Backend `Dockerfile`
```dockerfile
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY . .

FROM node:20-alpine
WORKDIR /app
COPY --from=builder /app /app
ENV NODE_ENV=production
EXPOSE 5000
CMD ["node", "src/server.js"]
```

#### Suggested Frontend `Dockerfile`
```dockerfile
FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
```

---

### 5. Database Backup and Disaster Recovery

#### A. Automated MongoDB Backups (`mongodump`)
For local or self-hosted MongoDB deployments:
```bash
# Execute full database archive dump:
mongodump --db=CSV2 --gzip --archive=/backups/CSV2_backup_$(date +%Y%m%d_%H%M%S).gz

# Restore from archive:
mongorestore --nsInclude="CSV2.*" --gzip --archive=/backups/CSV2_backup_20261104.gz
```

#### B. MongoDB Atlas Cloud Backups
When deployed on MongoDB Atlas:
- Enable Continuous Cloud Backups (Point-in-Time Recovery with 1-minute granularity).
- Configure automated cross-region snapshot replication for disaster recovery.

---

### 6. Health Checks, Logging, and Monitoring

1. **Synthetic Health Probing**:
   External uptime monitors (e.g., BetterStack, UptimeRobot, AWS Route53) should poll:
   ```
   GET https://campussynq.institution.edu/api/v1/health
   ```
   Ensures both Node.js HTTP server and MongoDB connection pool are healthy.
2. **Log Management**:
   In production, `NODE_ENV=production` formats Morgan logs using the Apache combined format. Logs should be forwarded to centralized collectors (Datadog, Grafana Loki, or ELK Stack).
3. **Graceful Shutdown**:
   The backend handles termination signals:
   ```javascript
   process.on('SIGTERM', async () => {
     console.log('SIGTERM received. Closing HTTP server and MongoDB connections...');
     server.close(() => {
       mongoose.connection.close(false, () => {
         process.exit(0);
       });
     });
   });
   ```

