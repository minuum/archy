import SoundCloudPlaylistClient from "./SoundCloudPlaylistClient";

export default function OriginalCeremonyPage() {
  return (
    <SoundCloudPlaylistClient
      initialTab="ceremony"
      showBackToHub
    />
  );
}
