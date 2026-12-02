import SoundCloudPlaylistClient from "@/app/original-ceremony/SoundCloudPlaylistClient";

export default async function EpWorkspacePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <SoundCloudPlaylistClient
      epId={id}
      epTitle={id === "next-ep" ? "Next EP · 작업곡 아카이브" : undefined}
      initialTab="notion"
      showBackToHub
    />
  );
}
