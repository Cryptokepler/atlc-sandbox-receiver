#!/usr/bin/env node
/**
 * ATLC Sandbox Webhook Receiver
 * 
 * Minimal test endpoint to validate KA AAS outbound webhooks.
 * Validates HMAC signatures and stores received webhooks.
 */

import express from 'express';
import crypto from 'crypto';

const app = express();
const PORT = process.env.PORT || 3000;
const SECRET = process.env.WEBHOOK_SECRET || 'atlc_staging_webhook_outbound_secret_xyz789';

// In-memory storage for received webhooks (last 100)
const webhooks = [];
const MAX_WEBHOOKS = 100;

// Middleware to capture raw body for HMAC verification
app.use(express.json({
  verify: (req, res, buf, encoding) => {
    req.rawBody = buf.toString(encoding || 'utf8');
  }
}));

/**
 * POST /atlc/webhook
 * Receive webhook from KA AAS
 */
app.post('/atlc/webhook', (req, res) => {
  const receivedAt = new Date().toISOString();
  const timestamp = req.headers['x-ka-timestamp'];
  const tenantId = req.headers['x-ka-tenant'];
  const signature = req.headers['x-ka-signature'];
  const event = req.headers['x-ka-event'];

  console.log(`[${receivedAt}] Webhook received:`, {
    event,
    tenant_id: tenantId,
    signature_length: signature?.length,
    body_size: req.rawBody?.length
  });

  // Validate required headers
  if (!timestamp || !tenantId || !signature || !event) {
    const missing = [];
    if (!timestamp) missing.push('X-KA-Timestamp');
    if (!tenantId) missing.push('X-KA-Tenant');
    if (!signature) missing.push('X-KA-Signature');
    if (!event) missing.push('X-KA-Event');

    console.warn(`[${receivedAt}] Missing headers:`, missing);
    
    return res.status(400).json({
      error: 'Missing required headers',
      missing,
      required: ['X-KA-Event', 'X-KA-Tenant', 'X-KA-Timestamp', 'X-KA-Signature']
    });
  }

  // Calculate expected HMAC signature
  // Format: HMAC-SHA256(secret, timestamp + "." + tenant_id + "." + body)
  const payload = `${timestamp}.${tenantId}.${req.rawBody}`;
  const expectedSignature = crypto
    .createHmac('sha256', SECRET)
    .update(payload)
    .digest('hex');

  const signatureValid = signature === expectedSignature;

  if (!signatureValid) {
    console.error(`[${receivedAt}] Invalid signature:`, {
      received: signature?.substring(0, 16) + '...',
      expected: expectedSignature?.substring(0, 16) + '...',
      payload_sample: payload.substring(0, 100) + '...'
    });

    return res.status(401).json({
      error: 'Invalid signature',
      signature_valid: false,
      hint: 'HMAC-SHA256 signature verification failed'
    });
  }

  // Store webhook
  const webhookEntry = {
    id: crypto.randomUUID(),
    received_at: receivedAt,
    event,
    tenant_id: tenantId,
    case_id: req.body.case?.id,
    status: req.body.case?.status,
    payload: req.body,
    signature_valid: true,
    headers: {
      event,
      tenant: tenantId,
      timestamp
    }
  };

  webhooks.push(webhookEntry);

  // Keep only last 100 webhooks
  if (webhooks.length > MAX_WEBHOOKS) {
    webhooks.shift();
  }

  console.log(`[${receivedAt}] ✅ Webhook accepted:`, {
    event,
    case_id: webhookEntry.case_id,
    status: webhookEntry.status,
    signature_valid: true,
    total_stored: webhooks.length
  });

  res.status(200).json({
    received: true,
    webhook_id: webhookEntry.id,
    event,
    case_id: webhookEntry.case_id,
    timestamp: receivedAt,
    signature_valid: true
  });
});

/**
 * GET /atlc/webhooks
 * View received webhooks
 */
app.get('/atlc/webhooks', (req, res) => {
  const limit = parseInt(req.query.limit, 10) || 20;
  const event = req.query.event;

  let filtered = webhooks;

  // Filter by event if specified
  if (event) {
    filtered = webhooks.filter(w => w.event === event);
  }

  // Return last N webhooks
  const recent = filtered.slice(-limit);

  res.json({
    count: filtered.length,
    total_stored: webhooks.length,
    limit,
    filter: event || 'all',
    webhooks: recent
  });
});

/**
 * GET /atlc/webhooks/:id
 * View specific webhook by ID
 */
app.get('/atlc/webhooks/:id', (req, res) => {
  const webhook = webhooks.find(w => w.id === req.params.id);

  if (!webhook) {
    return res.status(404).json({
      error: 'Webhook not found',
      id: req.params.id
    });
  }

  res.json(webhook);
});

/**
 * DELETE /atlc/webhooks
 * Clear all stored webhooks
 */
app.delete('/atlc/webhooks', (req, res) => {
  const count = webhooks.length;
  webhooks.length = 0;

  console.log(`[${new Date().toISOString()}] Cleared ${count} webhooks`);

  res.json({
    cleared: count,
    remaining: webhooks.length
  });
});

/**
 * GET /health
 * Health check endpoint
 */
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    webhooks_stored: webhooks.length,
    timestamp: new Date().toISOString()
  });
});

/**
 * GET /
 * API documentation
 */
app.get('/', (req, res) => {
  res.json({
    name: 'ATLC Sandbox Webhook Receiver',
    version: '1.0.0',
    endpoints: {
      'POST /atlc/webhook': 'Receive webhook from KA AAS (requires HMAC signature)',
      'GET /atlc/webhooks': 'List received webhooks (query: ?limit=N&event=EVENT)',
      'GET /atlc/webhooks/:id': 'Get specific webhook by ID',
      'DELETE /atlc/webhooks': 'Clear all stored webhooks',
      'GET /health': 'Health check'
    },
    webhook_secret: SECRET === 'atlc_staging_webhook_outbound_secret_xyz789' 
      ? 'default (staging)' 
      : 'custom',
    webhooks_stored: webhooks.length,
    max_storage: MAX_WEBHOOKS
  });
});

// Start server
app.listen(PORT, '0.0.0.0', () => {
  console.log('═══════════════════════════════════════════════════════');
  console.log('  ATLC Sandbox Webhook Receiver');
  console.log('═══════════════════════════════════════════════════════');
  console.log(`  Port:         ${PORT}`);
  console.log(`  Secret:       ${SECRET === 'atlc_staging_webhook_outbound_secret_xyz789' ? 'default (staging)' : 'custom'}`);
  console.log(`  Max storage:  ${MAX_WEBHOOKS} webhooks`);
  console.log('═══════════════════════════════════════════════════════');
  console.log('');
  console.log('Endpoints:');
  console.log('  POST   /atlc/webhook     - Receive webhook');
  console.log('  GET    /atlc/webhooks    - List webhooks');
  console.log('  GET    /atlc/webhooks/:id - Get webhook by ID');
  console.log('  DELETE /atlc/webhooks    - Clear all webhooks');
  console.log('  GET    /health           - Health check');
  console.log('');
  console.log('Ready to receive webhooks...');
  console.log('');
});
