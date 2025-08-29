const express = require('express');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const nodemailer = require('nodemailer');
const Airtable = require('airtable');

const app = express();
app.use(express.raw({ type: 'application/json' }));
app.use(express.json());

const base = new Airtable({ apiKey: process.env.AIRTABLE_API_KEY }).base('appUNIsu8KgvOlmi0');

const transporter = nodemailer.createTransporter({
  service: 'gmail',
  auth: {
    user: process.env.GMAIL_USER,
    pass: process.env.GMAIL_APP_PASSWORD
  }
});

let logs = [];

function log(msg) {
  const entry = { time: new Date().toISOString(), message: msg };
  logs.push(entry);
  if (logs.length > 50) logs = logs.slice(-50);
  console.log(msg);
}

async function sendAlert(data) {
  try {
    await transporter.sendMail({
      from: process.env.GMAIL_USER,
      to: process.env.GMAIL_USER,
      subject: 'Payment Failed Alert',
      html: `<h3>Payment Failed</h3><p>Customer: ${data.email}</p><p>Amount: $${(data.amount/100).toFixed(2)}</p><p>Reason: ${data.reason}</p><p>Charge: ${data.chargeId}</p>`
    });
    log('Email sent successfully');
  } catch (err) {
    log('Email failed: ' + err.message);
  }
}

async function saveToAirtable(data) {
  try {
    await base('Failed Payments').create([{
      fields: {
        'Customer Email': data.email,
        'Payment Amount': data.amount / 100,
        'Failure Reason': data.reason,
        'Charge ID': data.chargeId,
        'Status': 'Failed'
      }
    }]);
    log('Saved to Airtable');
  } catch (err) {
    log('Airtable failed: ' + err.message);
  }
}

app.get('/', (req, res) => {
  res.json({
    name: 'Failed Payment Monitor',
    status: 'running',
    endpoints: ['/', '/health', '/logs', '/test', '/webhook']
  });
});

app.get('/health', (req, res) => {
  res.json({ status: 'healthy', timestamp: new Date().toISOString() });
});

app.get('/logs', (req, res) => {
  res.json({ logs: logs.slice(-20) });
});

app.post('/test', async (req, res) => {
  log('Manual test started');
  
  const testData = {
    email: 'test@example.com',
    amount: 2500,
    reason: 'Test payment failure',
    chargeId: 'ch_test123456'
  };
  
  await sendAlert(testData);
  
  res.json({ message: 'Test alert sent', timestamp: new Date().toISOString() });
});

app.post('/webhook', async (req, res) => {
  try {
    const event = JSON.parse(req.body);
    log('Received webhook: ' + event.type);
    
    if (event.type === 'charge.failed') {
      const charge = event.data.object;
      const paymentData = {
        email: charge.billing_details?.email || 'No email provided',
        amount: charge.amount,
        reason: charge.failure_message || 'No reason provided',
        chargeId: charge.id
      };
      
      log('Processing failed charge: ' + paymentData.chargeId);
      
      await sendAlert(paymentData);
      await saveToAirtable(paymentData);
    }
    
    res.json({ received: true });
  } catch (error) {
    log('Webhook error: ' + error.message);
    res.status(400).json({ error: 'Webhook processing failed' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  log('Failed payment monitor started on port ' + PORT);
});