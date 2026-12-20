import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Terms of Service - Finall',
  description: 'Terms of Service for the Finall accounts-payable and invoice audit workspace.',
};

const wrap: React.CSSProperties = { minHeight: '100vh', background: '#f8fafc', padding: '48px 20px', color: '#111827' };
const card: React.CSSProperties = { maxWidth: 860, margin: '0 auto', background: '#fff', border: '1px solid #e5e7eb', borderRadius: 16, padding: '40px 44px', lineHeight: 1.7, fontSize: 15 };
const h2: React.CSSProperties = { fontSize: 18, marginTop: 28, marginBottom: 8, fontWeight: 700 };
const muted: React.CSSProperties = { color: '#6b7280', fontSize: 13 };

export default function TermsPage() {
  return (
    <div style={wrap}>
      <div style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 18 }}>Finall</strong>
          <div style={{ display: 'flex', gap: 16, fontSize: 14 }}>
            <Link href="/login">Sign in</Link>
            <Link href="/privacy">Privacy Policy</Link>
          </div>
        </div>

        <h1 style={{ fontSize: 30, margin: '28px 0 4px', letterSpacing: '-.02em' }}>Terms of Service</h1>
        <p style={muted}>Last updated: December 20, 2026</p>

        <p>
          These Terms of Service (&quot;Terms&quot;) govern your use of Finall (&quot;Finall&quot;, &quot;we&quot;, &quot;us&quot;).
          By creating an account or using the service, you agree to these Terms.
        </p>

        <h2 style={h2}>1. The service</h2>
        <p>
          Finall provides a workspace for reading invoice emails, extracting invoice data, tracking payments, and running audit checks.
          You can connect mailboxes such as Gmail or IMAP accounts and upload invoice files. Features may change or be discontinued over time.
        </p>

        <h2 style={h2}>2. Accounts and security</h2>
        <p>
          You must provide accurate registration information and keep your password confidential. You are responsible for activity in your workspace
          and for ensuring you have authority to connect any mailbox you add.
        </p>

        <h2 style={h2}>3. Connected mailboxes and third-party services</h2>
        <p>
          When you connect Gmail, you authorize us to access the mailbox using the permissions you approve on Google&apos;s consent screen.
          Your use of Google services is also subject to Google&apos;s terms. You may disconnect a mailbox at any time from the Inbox page.
        </p>

        <h2 style={h2}>4. Acceptable use</h2>
        <ul>
          <li>Do not use the service to violate law, infringe rights, or process data you are not authorized to access.</li>
          <li>Do not attempt to disrupt, reverse engineer, or gain unauthorized access to the service or other users&apos; data.</li>
          <li>Do not use the service to send spam or malicious content.</li>
        </ul>

        <h2 style={h2}>5. Customer data</h2>
        <p>
          You retain ownership of the data you submit or connect to the service. You grant us a limited license to process that data to provide the service
          as described in our <Link href="/privacy">Privacy Policy</Link>.
        </p>

        <h2 style={h2}>6. Disclaimers</h2>
        <p>
          Invoice extraction and audit findings are provided for informational purposes and may contain errors. You remain responsible for reviewing invoices,
          approvals, and payments before taking financial action.
        </p>

        <h2 style={h2}>7. Limitation of liability</h2>
        <p>
          To the maximum extent permitted by law, Finall is not liable for indirect, incidental, special, or consequential damages, or for lost profits,
          revenue, or data arising from your use of the service.
        </p>

        <h2 style={h2}>8. Termination</h2>
        <p>
          You may stop using the service and request deletion of your workspace at any time. We may suspend or terminate access for violations of these Terms
          or to protect the service and its users.
        </p>

        <h2 style={h2}>9. Changes</h2>
        <p>
          We may update these Terms from time to time. Material changes will be posted on this page with an updated date. Continued use after changes
          means you accept the revised Terms.
        </p>

        <h2 style={h2}>10. Contact</h2>
        <p>
          For questions about these Terms, contact us at <a href="mailto:support@your-domain.com">support@your-domain.com</a>.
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
