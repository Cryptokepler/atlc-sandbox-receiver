# ATLC Sandbox Webhook Receiver

Minimal test endpoint to validate KA AAS outbound webhooks in staging.

## Purpose

Simulates an external ATLC webhook receiver to validate:
- HMAC signature verification
- Webhook payload structure
- End-to-end flow from KA staging to external system

**Not for production.** This is a technical validation tool.

---

## Features

- ✅ HMAC-SHA256 signature validation
- ✅ Stores last 100 received webhooks in memory
- ✅ RESTful API to inspect received webhooks
- ✅ Clear logging with timestamps
- ✅ Health check endpoint

---

## API Endpoints

### POST /atlc/webhook

Receive webhook from KA AAS.

**Headers** (required):
```
X-KA-Event: case.created | case.resolved
X-KA-Tenant: <tenant-uuid>
X-KA-Timestamp: <unix-timestamp>
X-KA-Signature: <hmac-sha256-hex>
```

**Body**:
```json
{
  "event": "case.created",
  "timestamp": "2026-03-28T04:00:00.000Z",
  "case": {
    "id": "uuid",
    "tenant_id": "uuid",
    "type": "atlc_transfer",
    "status": "new",
    ...
  }
}
```

**Response (200 OK)**:
```json
{
  "received": true,
  "webhook_id": "uuid",
  "event": "case.created",
  "case_id": "uuid",
  "timestamp": "2026-03-28T04:00:00.123Z",
  "signature_valid": true
}
```

**Response (401 Unauthorized)**:
```json
{
  "error": "Invalid signature",
  "signature_valid": false
}
```

---

### GET /atlc/webhooks

List received webhooks.

**Query params**:
- `limit` (default: 20) - Number of webhooks to return
- `event` (optional) - Filter by event name

**Response**:
```json
{
  "count": 10,
  "total_stored": 10,
  "limit": 20,
  "filter": "all",
  "webhooks": [
    {
      "id": "uuid",
      "received_at": "2026-03-28T04:00:00.123Z",
      "event": "case.created",
      "tenant_id": "uuid",
      "case_id": "uuid",
      "status": "new",
      "payload": {...},
      "signature_valid": true,
      "headers": {...}
    }
  ]
}
```

---

### GET /atlc/webhooks/:id

Get specific webhook by ID.

**Response**:
```json
{
  "id": "uuid",
  "received_at": "2026-03-28T04:00:00.123Z",
  "event": "case.created",
  "payload": {...}
}
```

---

### DELETE /atlc/webhooks

Clear all stored webhooks.

**Response**:
```json
{
  "cleared": 10,
  "remaining": 0
}
```

---

### GET /health

Health check.

**Response**:
```json
{
  "status": "ok",
  "uptime": 1234.56,
  "webhooks_stored": 10,
  "timestamp": "2026-03-28T04:00:00.123Z"
}
```

---

## Configuration

### Environment Variables

- `PORT` (default: 3000) - Server port
- `WEBHOOK_SECRET` (default: `atlc_staging_webhook_outbound_secret_xyz789`) - HMAC secret

**Important**: The secret must match the value in KA staging's `webhook_configs.webhook_secret`.

---

## Deployment

### Railway (Recommended)

1. Create new Railway project
2. Connect GitHub repo
3. Set environment variable:
   ```
   WEBHOOK_SECRET=atlc_staging_webhook_outbound_secret_xyz789
   ```
4. Deploy (automatic HTTPS)

### Render

1. Create new Web Service
2. Connect GitHub repo
3. Set environment variable
4. Deploy

### Local Testing

```bash
npm install
npm start
```

Then configure KA staging to send webhooks to `http://localhost:3000/atlc/webhook`.

---

## HMAC Signature Verification

**Algorithm**: HMAC-SHA256

**Payload format**:
```
timestamp + "." + tenant_id + "." + body
```

**Example** (JavaScript):
```javascript
const crypto = require('crypto');

const timestamp = '1774672000';
const tenantId = '550e8400-e29b-41d4-a716-446655440001';
const body = JSON.stringify({ event: 'case.created', ... });
const secret = 'atlc_staging_webhook_outbound_secret_xyz789';

const payload = `${timestamp}.${tenantId}.${body}`;
const signature = crypto
  .createHmac('sha256', secret)
  .update(payload)
  .digest('hex');

console.log('X-KA-Signature:', signature);
```

**Verification**:
```javascript
const receivedSignature = req.headers['x-ka-signature'];
const isValid = receivedSignature === signature;
```

---

## Testing

### 1. Health Check

```bash
curl https://your-app.railway.app/health
```

Expected: `{"status":"ok", ...}`

### 2. Send Test Webhook (with valid signature)

```bash
# Calculate signature first
node -e "
const crypto = require('crypto');
const timestamp = Math.floor(Date.now() / 1000).toString();
const tenantId = '550e8400-e29b-41d4-a716-446655440001';
const body = JSON.stringify({
  event: 'case.created',
  timestamp: new Date().toISOString(),
  case: { id: 'test-123', status: 'new' }
});
const secret = 'atlc_staging_webhook_outbound_secret_xyz789';
const payload = timestamp + '.' + tenantId + '.' + body;
const signature = crypto.createHmac('sha256', secret).update(payload).digest('hex');
console.log('Timestamp:', timestamp);
console.log('Signature:', signature);
console.log('Body:', body);
"

# Then send request with those values
curl -X POST https://your-app.railway.app/atlc/webhook \
  -H "Content-Type: application/json" \
  -H "X-KA-Event: case.created" \
  -H "X-KA-Tenant: 550e8400-e29b-41d4-a716-446655440001" \
  -H "X-KA-Timestamp: <timestamp-from-above>" \
  -H "X-KA-Signature: <signature-from-above>" \
  -d '<body-from-above>'
```

Expected: `{"received":true, "signature_valid":true, ...}`

### 3. View Received Webhooks

```bash
curl https://your-app.railway.app/atlc/webhooks
```

Expected: List of webhooks with `signature_valid: true`

---

## Integration with KA Staging

1. Deploy this receiver to Railway/Render
2. Get public HTTPS URL (e.g., `https://atlc-sandbox-xyz.railway.app`)
3. Update KA staging database:

```sql
UPDATE webhook_configs 
SET webhook_url = 'https://atlc-sandbox-xyz.railway.app/atlc/webhook'
WHERE tenant_id = '550e8400-e29b-41d4-a716-446655440001';
```

4. Trigger test event in KA staging (create case via POST /v1/events/message-inbound)
5. Check webhook delivery:

```sql
SELECT id, status, http_status, delivered_at 
FROM webhook_deliveries 
ORDER BY created_at DESC LIMIT 5;
```

6. View received webhook:

```bash
curl https://atlc-sandbox-xyz.railway.app/atlc/webhooks
```

---

## Validation Checklist

- [ ] Receiver responds 200 OK to valid webhook
- [ ] HMAC signature validation works
- [ ] `case.created` event received and stored
- [ ] `case.resolved` event received and stored
- [ ] KA staging records `status='success'` in `webhook_deliveries`
- [ ] Receiver allows inspecting received payloads via GET /atlc/webhooks

---

## Logs

Server logs include:
- Received webhooks with event, tenant, case_id
- Signature validation results
- Errors with details

Example:
```
[2026-03-28T04:00:00.123Z] Webhook received: {
  event: 'case.created',
  tenant_id: '550e8400-e29b-41d4-a716-446655440001',
  signature_length: 64,
  body_size: 345
}
[2026-03-28T04:00:00.125Z] ✅ Webhook accepted: {
  event: 'case.created',
  case_id: 'abc123...',
  status: 'new',
  signature_valid: true,
  total_stored: 1
}
```

---

## Limitations

- **In-memory storage**: Webhooks lost on restart
- **Max 100 webhooks**: Older webhooks discarded
- **No persistence**: No database
- **No authentication**: Public endpoint (use HMAC only)
- **Single instance**: Not horizontally scalable

**These limitations are acceptable** for staging validation purposes.

---

## Security Notes

1. **HMAC signature required**: All webhooks must have valid signature
2. **Public endpoint**: Anyone can POST, but invalid signatures are rejected
3. **No sensitive data**: This is a test receiver, do not store production data
4. **Ephemeral**: Can be deleted after validation

---

## Maintenance

**Clear stored webhooks**:
```bash
curl -X DELETE https://your-app.railway.app/atlc/webhooks
```

**Check health**:
```bash
curl https://your-app.railway.app/health
```

---

## Support

This is a minimal validation tool. For issues, check:
1. Logs on Railway/Render dashboard
2. HMAC signature calculation
3. KA staging `webhook_deliveries` table

---

**Version**: 1.0.0  
**Created**: 2026-03-28  
**Purpose**: KA AAS Phase 3 E2E validation
