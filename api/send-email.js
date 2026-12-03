export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { subject, bookingDetails, customerEmail, customerName, slipBase64, slipFileName, testMode, requestType } = req.body || {};

    // The booking form always sends all three. A request missing any of them did not
    // come from the form (bots have hit this endpoint with empty bodies), so send nothing.
    const isFilled = (v) => typeof v === 'string' && v.trim() !== '';
    if (!isFilled(subject) || !isFilled(bookingDetails) || !isFilled(customerEmail)
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail.trim())) {
      return res.status(400).json({ error: 'Missing or invalid booking details' });
    }

    // 'invoice' = credit card chosen: nothing has been paid yet, only an invoice is requested.
    const isInvoice = requestType === 'invoice';

    const RESEND_API_KEY = process.env.RESEND_API_KEY;
    const ADMIN_EMAIL = 'adaywithelephants@gmail.com';
    const TEST_EMAIL = 'wongchapat.james@gmail.com';

    // Test mode: never touch the real admin inbox, and tag every subject.
    const adminRecipient = testMode ? TEST_EMAIL : ADMIN_EMAIL;
    const tag = testMode ? '[TEST] ' : '';

    if (!RESEND_API_KEY) {
      console.error('RESEND_API_KEY is not set');
      return res.status(500).json({ error: 'RESEND_API_KEY not configured' });
    }

    const attachments = [];
    if (slipBase64) {
      const base64Data = slipBase64.replace(/^data:image\/\w+;base64,/, '');
      attachments.push({
        filename: slipFileName || 'payment-slip.jpg',
        content: base64Data,
      });
    }

    const adminHtml = `
      <div style="font-family:Arial,sans-serif;max-width:600px;">
        ${testMode ? '<div style="background:#FFF3CD;border:1px solid #FFB74D;padding:10px;border-radius:8px;margin-bottom:12px;color:#8B6914;font-weight:bold;">TEST MODE — this is a test email, not a real booking.</div>' : ''}
        <h2 style="color:#4CAF50;">${isInvoice ? 'New Invoice Request (credit card — not paid yet)' : 'New Booking Payment'}</h2>
        <pre style="background:#f5f5f5;padding:15px;border-radius:8px;font-size:14px;line-height:1.6;">${bookingDetails}</pre>
        ${slipBase64 ? '<p style="color:#888;font-size:13px;">Payment slip attached to this email.</p>' : ''}
      </div>
    `;

    const adminPayload = {
      from: 'A Day in Chiangmai <booking@adaywithelephants.com>',
      to: [adminRecipient],
      subject: tag + subject,
      html: adminHtml,
    };

    if (attachments.length > 0) {
      adminPayload.attachments = attachments;
    }

    const adminRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(adminPayload),
    });

    const adminResult = await adminRes.json();
    console.log('Admin email result:', JSON.stringify(adminResult));

    if (!adminRes.ok) {
      console.error('Admin email failed:', JSON.stringify(adminResult));
      return res.status(500).json({ error: 'Failed to send admin email', details: adminResult });
    }

    let customerResult = null;

    {
      const customerHeading = isInvoice ? 'Booking Request Received' : 'Booking Confirmed!';
      const customerBody = isInvoice
        ? 'Thank you for your booking request! We have received your details. Our team will send an invoice for credit card payment to this email address within <strong>3 hours</strong>. Your booking will be confirmed once the payment is completed.'
        : 'Thank you for your booking! We have received your information and payment details. Our team will contact you within <strong>3 hours</strong> to confirm your reservation.';
      const customerSubject = isInvoice
        ? 'Booking Request Received - A Day in Chiangmai'
        : 'Booking Confirmed - A Day in Chiangmai';

      const customerHtml = `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
          ${testMode ? '<div style="background:#FFF3CD;border:1px solid #FFB74D;padding:10px;border-radius:8px;margin-bottom:12px;color:#8B6914;font-weight:bold;text-align:center;">TEST MODE — this is a test email, not a real booking.</div>' : ''}
          <div style="background:#8B7355;padding:20px;border-radius:12px 12px 0 0;text-align:center;">
            <h1 style="color:white;margin:0;font-size:22px;">A Day in Chiangmai</h1>
            <p style="color:#ddd;margin:5px 0 0;">Elephant Sanctuary Experience</p>
          </div>
          <div style="background:white;padding:25px;border:1px solid #eee;">
            <h2 style="color:#4CAF50;text-align:center;">${customerHeading}</h2>
            <p style="color:#555;line-height:1.6;">Dear ${customerName || 'Guest'},</p>
            <p style="color:#555;line-height:1.6;">${customerBody}</p>
            <div style="background:#f9f6f2;padding:15px;border-radius:8px;margin:15px 0;">
              <pre style="font-size:13px;line-height:1.6;color:#555;margin:0;white-space:pre-wrap;">${bookingDetails}</pre>
            </div>
            <div style="background:#FFF8E7;border-left:3px solid #FFB74D;padding:12px;border-radius:0 8px 8px 0;margin:15px 0;">
              <p style="margin:0;color:#8B7355;font-size:14px;">For urgent inquiries, contact us directly:</p>
              <p style="margin:5px 0 0;"><a href="https://wa.me/66909962308" style="color:#25D366;font-weight:bold;text-decoration:none;">WhatsApp: +66 90 996 2308</a></p>
            </div>
          </div>
          <div style="background:#f5f1ec;padding:15px;border-radius:0 0 12px 12px;text-align:center;">
            <p style="color:#999;font-size:12px;margin:0;">A Day in Chiangmai | Elephant Sanctuary</p>
          </div>
        </div>
      `;

      const custRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: 'A Day in Chiangmai <booking@adaywithelephants.com>',
          to: [testMode ? TEST_EMAIL : customerEmail],
          subject: tag + customerSubject,
          html: customerHtml,
        }),
      });

      customerResult = await custRes.json();
      console.log('Customer email result:', JSON.stringify(customerResult));

      // Customer send is best-effort normally, but a test run must surface the failure.
      if (testMode && !custRes.ok) {
        return res.status(500).json({ error: 'Failed to send customer email', details: customerResult });
      }
    }

    return res.status(200).json({
      success: true,
      testMode: !!testMode,
      sentTo: { admin: adminRecipient, customer: testMode ? TEST_EMAIL : customerEmail },
      adminEmail: adminResult,
      customerEmail: customerResult,
    });

  } catch (error) {
    console.error('Email error:', error);
    return res.status(500).json({ error: error.message });
  }
}
