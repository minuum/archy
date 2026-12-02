import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "archy — EIN Music Archive & SoundCloud Kit",
  description:
    "Original Ceremony, 노션 트랙리스트, 유튜브 320kbps MP3 추출 및 Firebase Storage 아카이브",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <body className="antialiased">{children}</body>
    </html>
  );
}
