import type { ReactNode } from 'react';
import './globals.css';
import { Providers } from '@/components/Providers';

export const metadata = { title: 'Dairy Farm ERP', description: 'Dairy farm management and analytics' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="kn">
      <body><Providers>{children}</Providers></body>
    </html>
  );
}
