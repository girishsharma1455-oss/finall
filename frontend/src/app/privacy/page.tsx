import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Privacy Policy - Finall',
  description: 'How Finall collects, uses, and protects your data, including Gmail data accessed through Google OAuth.',
};

export default function PrivacyPolicyPage() {
  return (
    <div className="legal-page">
      <div className="legal-card">
        <div className="legal-head">
          <strong style={{ fontSize: 17, letterSpacing: '-0.02em' }}>finall</strong>
          <div className="legal-links">
            <Link href="/login" className="link">Sign in</Link>
            <Link href="/terms" className="link">Terms of Service</Link>
          </div>
        </div>

        <h1>Privacy Policy</h1>
        <p className="legal-meta">Last updated: December 20, 2026</p>

        <p>
          Finall (&quot;Finall&quot;, &quot;we&quot;, &quot;us&quot;) provides an accounts-payable workspace that reads invoice emails,
          extracts invoice data, reconciles payments, and runs audit checks. This policy explains what we collect, how we use it,
          and the choices you have.
        </p>

        <h2>1. Information we collect</h2>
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

        <h2>2. How we use information</h2>
        <ul>
          <li>To provide the service: ingest invoice emails, extract invoice fields, match payments, and generate audit findings.</li>
          <li>To authenticate users and secure workspaces.</li>
          <li>To send service messages such as invoice reminders and account notifications you request.</li>
          <li>To debug, prevent abuse, and improve the reliability of the service.</li>
        </ul>

        <h2 id="google-user-data">3. Google user data and Limited Use</h2>
        <p>
          Finall&apos;s use and transfer to any other app of information received from Google APIs will adhere to the{' '}
          <a className="link" href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">Google API Services User Data Policy</a>,
          including the Limited Use requirements.
        </p>
        <ul>
          <li>We use Gmail data only to provide and improve the invoice ingestion and audit features that you explicitly request.</li>
          <li>We do not sell Gmail data, use it for advertising, or use it to train generalized AI/ML models.</li>
          <li>We do not allow humans to read your Gmail data unless necessary for security purposes, to comply with law, or with your explicit consent.</li>
          <li>We do not transfer Gmail data to third parties except as needed to provide the service, comply with law, or as part of a merger/acquisition with appropriate notice.</li>
          <li>You can disconnect Gmail at any time from the Inbox page; we then stop accessing the mailbox and delete stored OAuth tokens.</li>
        </ul>

        <h2>4. Sharing</h2>
        <p>
          We do not sell personal information. We share data only with service providers that help us host, secure, and operate the service
          (for example cloud hosting and email delivery providers) under confidentiality obligations, or when required by law.
        </p>

        <h2>5. Data retention and deletion</h2>
        <p>
          We retain workspace data while your account is active. You may request deletion of your account and associated data at any time by
          contacting us. Disconnecting a mailbox stops further ingestion and removes stored OAuth tokens.
        </p>

        <h2>6. Security</h2>
        <p>
          We use industry-standard safeguards including encryption in transit (HTTPS), hashed passwords, scoped OAuth tokens, and access controls.
          No method of transmission or storage is completely secure.
        </p>

        <h2>7. Contact</h2>
        <p>
          For privacy questions or requests, contact us at <a className="link" href="mailto:support@your-domain.com">support@your-domain.com</a>.
        </p>

        <p className="legal-meta" style={{ marginTop: 32 }}>
          Replace the company name, contact email, and domain placeholders with your real business details before submitting for Google verification.
        </p>

        <div style={{ marginTop: 20 }}>
          <Link href="/login" className="back-link" style={{ marginBottom: 0 }}>← Back to sign in</Link>
        </div>
      </div>
    </div>
  );
}
