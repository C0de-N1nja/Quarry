import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import 'leaflet/dist/leaflet.css';
import { QuarryProvider } from '@/context/QuarryContext';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'Quarry | Lead Intelligence & Pitch Studio',
  description: 'Reproducible local business client hunting and pitch studio architecture.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`dark ${geistSans.variable} ${geistMono.variable}`} data-theme="dark" suppressHydrationWarning>
      <body className="min-h-screen quarry-grid-bg font-sans antialiased text-[#cfcfcf] selection:bg-emerald-500/20 selection:text-emerald-300" suppressHydrationWarning>
        <QuarryProvider>
          {children}
        </QuarryProvider>
      </body>
    </html>
  );
}
