import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Privacy Policy - Finall',
  description: 'How Finall collects, uses, and protects your data, including Gmail data accessed through Google OAuth.',
};

const wrap: React.CSSProperties = { minHeight: '100vh', background: '#f8fafc', padding: '48px 20px', color: '#111827' };
const card: React.CSSProperties = { maxWidth: 860, margin: '0 auto', background: '#fff', border: '1px solid #e5e7eb', borderRadius: 16, padding: '40px 44px', lineHeight: 1.7, fontSize: 15 };
const h2: React.CSSProperties = { fontSize: 18, marginTop: 28, marginBottom: 8, fontWeight: 700 };
const muted: React.CSSProperties = { color: '#6b7280', fontSize: 13 };

export default function PrivacyPolicyPage() {
  return (
    <div style={wrap}>
      <div style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 18 }}>Finall</strong>
          <div style={{ display: 'flex', gap: 16, fontSize: 14 }}>
            <Link href="/login">Sign in</Link>
            <Link href="/terms">Terms of Service</Link>
          </div>
        </div>

        <h1 style={{ fontSize: 30, margin: '28px 0 4px', letterSpacing: '-.02em' }}>Privacy Policy</h1>
        <p style={muted}>Last updated: December 20, 2026</p>

        <p>
          Finall (&quot;Finall&quot;, &quot;we&quot;, &quot;us&quot;) provides an accounts-payable workspace that reads invoice emails,
          extracts invoice data, reconciles payments, and runs audit checks. This policy explains what we collect, how we use it,
          and the choices you have.
        </p>

        <h2 style={h2}>1. Information we collect</h2>
        <p>
          <strong>Account information:</strong> your name, work email address, password (stored as a salted hash), and workspace/company name.
        </p>
        <p>
          <strong>Email and mailbox data:</strong> when you connect a mailbox, we access the messages needed to ingest invoices. From Gmail this includes
          message content, headers (sender, recipient, subject, date), labels, and attachments. For IMAP mailboxes we use the credentials you provide
          (stored encrypted or access-controlled in our database) to read the folders you configure.
        </p>
        <p>
          <strong>Invoice and payment data:</strong> invoice details extracted from messages and attachments, vendor records, purchase orders, payment
          records, audit findings, and activity logs.
        </p>
        <p>
          <strong>Usage data:</strong> basic technical logs such as IP address, browser type, and actions taken in the workspace, used for security and reliability.
        </p>

        <h2 style={h2}>2. How we use information</h2>
        <ul>
          <li>To provide the service: ingest invoice emails, extract invoice fields, match payments, and generate audit findings.</li>
          <li>To authenticate users and secure workspaces.</li>
          <li>To send service messages such as invoice reminders and account notifications you request.</li>
          <li>To debug, prevent abuse, and improve the reliability of the service.</li>
        </ul>

        <h2 id="google-user-data" style={h2}>3. Google user data and Limited Use</h2>
        <p>
          Finall&apos;s use and transfer to any other app of information received from Google APIs will adhere to the{' '}
          <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">Google API Services User Data Policy</a>,
          including the Limited Use requirements.
        </p>
        <ul>
          <li>We use Gmail data only to provide and improve the invoice ingestion and audit features that you explicitly request.</li>
          <li>We do not sell Gmail data, use it for advertising, or use it to train generalized AI/ML models.</li>
          <li>We do not allow humans to read your Gmail data unless necessary for security purposes, to comply with law, or with your explicit consent.</li>
          <li>We do not transfer Gmail data to third parties except as needed to provide the service, comply with law, or as part of a merger/acquisition with appropriate notice.</li>
          <li>You can disconnect Gmail at any time from the Inbox page; we then stop accessing the mailbox and delete stored OAuth tokens.</li>
        </ul>

        <h2 style={h2}>4. Sharing</h2>
        <p>
          We do not sell personal information. We share data only with service providers that help us host, secure, and operate the service
          (for example cloud hosting and email delivery providers) under confidentiality obligations, or when required by law.
        </p>

        <h2 style={h2}>5. Data retention and deletion</h2>
        <p>
          We retain workspace data while your account is active. You may request deletion of your account and associated data at any time by
          contacting us. Disconnecting a mailbox stops further ingestion and removes stored OAuth tokens.
        </p>

        <h2 style={h2}>6. Security</h2>
        <p>
          We use industry-standard safeguards including encryption in transit (HTTPS), hashed passwords, scoped OAuth tokens, and access controls.
          No method of transmission or storage is completely secure.
        </p>

        <h2 style={h2}>7. Contact</h2>
        <p>
          For privacy questions or requests, contact us at <a href="mailto:support@your-domain.com">support@your-domain.com</a>.
        </p>

        <p style={{ ...muted, marginTop: 32 }}>
          Replace the company name, contact email, and domain placeholders with your real business details before submitting for Google verification.
        </p>

        <div style={{ marginTop: 24 }}>
          <Link href="/login" style={{ fontSize: 14 }}>Back to sign in</Link>
        </div>
      </div>
    </div>
  );
}
