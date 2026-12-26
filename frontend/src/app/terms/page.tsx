import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Terms of Service - Finall',
  description: 'Terms of Service for the Finall accounts-payable and invoice audit workspace.',
};

export default function TermsPage() {
  return (
    <div className="legal-page">
      <div className="legal-card">
        <div className="legal-head">
          <strong style={{ fontSize: 17, letterSpacing: '-0.02em' }}>finall</strong>
          <div className="legal-links">
            <Link href="/login" className="link">Sign in</Link>
            <Link href="/privacy" className="link">Privacy Policy</Link>
          </div>
        </div>

        <h1>Terms of Service</h1>
        <p className="legal-meta">Last updated: December 20, 2026</p>

        <p>
          These Terms of Service (&quot;Terms&quot;) govern your use of Finall (&quot;Finall&quot;, &quot;we&quot;, &quot;us&quot;).
          By creating an account or using the service, you agree to these Terms.
        </p>

        <h2>1. The service</h2>
        <p>
          Finall provides a workspace for reading invoice emails, extracting invoice data, tracking payments, and running audit checks.
          You can connect mailboxes such as Gmail or IMAP accounts and upload invoice files. Features may change or be discontinued over time.
        </p>

        <h2>2. Accounts and security</h2>
        <p>
          You must provide accurate registration information and keep your password confidential. You are responsible for activity in your workspace
          and for ensuring you have authority to connect any mailbox you add.
        </p>

        <h2>3. Connected mailboxes and third-party services</h2>
        <p>
          When you connect Gmail, you authorize us to access the mailbox using the permissions you approve on Google&apos;s consent screen.
          Your use of Google services is also subject to Google&apos;s terms. You may disconnect a mailbox at any time from the Inbox page.
        </p>

        <h2>4. Acceptable use</h2>
        <ul>
          <li>Do not use the service to violate law, infringe rights, or process data you are not authorized to access.</li>
          <li>Do not attempt to disrupt, reverse engineer, or gain unauthorized access to the service or other users&apos; data.</li>
          <li>Do not use the service to send spam or malicious content.</li>
        </ul>

        <h2>5. Customer data</h2>
        <p>
          You retain ownership of the data you submit or connect to the service. You grant us a limited license to process that data to provide the service
          as described in our <Link href="/privacy" className="link">Privacy Policy</Link>.
        </p>

        <h2>6. Disclaimers</h2>
        <p>
          Invoice extraction and audit findings are provided for informational purposes and may contain errors. You remain responsible for reviewing invoices,
          approvals, and payments before taking financial action.
        </p>

        <h2>7. Limitation of liability</h2>
        <p>
          To the maximum extent permitted by law, Finall is not liable for indirect, incidental, special, or consequential damages, or for lost profits,
          revenue, or data arising from your use of the service.
        </p>

        <h2>8. Termination</h2>
        <p>
          You may stop using the service and request deletion of your workspace at any time. We may suspend or terminate access for violations of these Terms
          or to protect the service and its users.
        </p>

        <h2>9. Changes</h2>
        <p>
          We may update these Terms from time to time. Material changes will be posted on this page with an updated date. Continued use after changes
          means you accept the revised Terms.
        </p>

        <h2>10. Contact</h2>
        <p>
          For questions about these Terms, contact us at <a className="link" href="mailto:support@your-domain.com">support@your-domain.com</a>.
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
