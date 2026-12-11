'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  { href: '/', label: 'Dashboard' },
  { href: '/listings', label: 'Listings & prices' },
  { href: '/orders', label: 'Orders' },
  { href: '/refunds', label: 'Refunds' },
];

export function SideNav() {
  const path = usePathname();
  return (
    <nav className="side">
      {LINKS.map(({ href, label }) => {
        const on = href === '/' ? path === '/' : path.startsWith(href);
        return (
          <Link key={href} href={href} className={on ? 'on' : ''}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
