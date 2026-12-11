import Link from 'next/link';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata = { title: 'eSIM back office' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header>
          <div className="bar">
            <strong>eSIM back office</strong>
            <nav>
              <Link href="/">Dashboard</Link>
              <Link href="/listings">Listings &amp; prices</Link>
              <Link href="/orders">Orders</Link>
              <Link href="/refunds">Refunds</Link>
            </nav>
          </div>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
