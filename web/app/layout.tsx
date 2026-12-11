import { Schibsted_Grotesk } from 'next/font/google';
import type { ReactNode } from 'react';
import { SideNav } from '../components/side-nav';
import './globals.css';

const font = Schibsted_Grotesk({ subsets: ['latin'] });

export const metadata = { title: 'eSIM back office' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={font.className}>
      <body>
        <SideNav />
        <main>{children}</main>
      </body>
    </html>
  );
}
