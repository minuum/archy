import type { Metadata } from "next";
import SoundCloudPlaylistClient from "./SoundCloudPlaylistClient";

export const metadata: Metadata = {
  title: "Original Ceremony — SoundCloud Playlist & Upload Kit",
  description:
    "외침 20주년 EIN 참여 7곡 SoundCloud 업로드용 플레이리스트 및 가사/크레딧 복붙 페이지",
};

export default function OriginalCeremonyPage() {
  return <SoundCloudPlaylistClient />;
}

