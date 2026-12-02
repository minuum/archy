import type { Metadata } from "next";
import SoundCloudPlaylistClient from "../original-ceremony/SoundCloudPlaylistClient";

export const metadata: Metadata = {
  title: "einarch — Original Ceremony & Music Archive",
  description:
    "EIN 음악 아카이브 (Original Ceremony 7곡 · 노션 트랙리스트 · 유튜브 320kbps MP3 추출)",
};

export default function EinarchPage() {
  return <SoundCloudPlaylistClient />;
}
