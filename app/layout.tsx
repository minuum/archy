import type { Metadata, Viewport } from "next";
import { GlobalPlayerProvider } from "@/components/GlobalPlayerProvider";
import { SwRegister } from "@/components/SwRegister";
import "./globals.css";

export const metadata: Metadata = {
  title: "archy — EIN Music Archive & SoundCloud Kit",
  description:
    "Original Ceremony, 노션 트랙리스트, 유튜브 320kbps MP3 추출 및 오프라인 연습 스튜디오",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "archy",
  },
};

export const viewport: Viewport = {
  themeColor: "#121212",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <body className="antialiased">
        <SwRegister />
        <GlobalPlayerProvider>{children}</GlobalPlayerProvider>
      </body>
    </html>
  );
}
