import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Finall — Invoice Audit Admin',
  description: 'Finall reads invoice emails, reconciles payments, and audits accounts payable.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
