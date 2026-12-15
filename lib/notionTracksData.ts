export interface TrackVersion {
  id: string;
  label: string;
  downloadedFile?: string;
  youtubeUrl?: string;
  audioUrl?: string;
  lyrics: string;
  bpm: number;
  musicKey: string;
  createdAt: string;
}

export interface NotionTrackItem {
  id: string;
  slug: string;
  title: string;
  artistsLine: string;
  genre: string;
  bpm: number;
  musicKey: string;
  altKey?: string;
  youtubeUrl: string;
  youtubeTitle?: string;
  audioUrl?: string;
  notionUrl: string;
  lyrics: string;
  downloadedFile?: string;
  activeVersionId?: string;
  versions?: TrackVersion[];
}

export const INITIAL_NOTION_TRACKS: NotionTrackItem[] = [
  {
    id: "422690fa4bd7808e9a3fd2598da8cf77",
    slug: "n01",
    title: "새벽고",
    artistsLine: "EIN",
    genre: "Hip-Hop / Type Beat",
    bpm: 120,
    musicKey: "-",
    youtubeUrl: "https://youtu.be/UOan2ewfcik",
    notionUrl: "https://app.notion.com/p/422690fa4bd7808e9a3fd2598da8cf77",
    lyrics: "",
    downloadedFile: "새벽고.mp3",
  },
  {
    id: "422690fa4bd7805bbb3cec24c1a409d0",
    slug: "n02",
    title: "파칭",
    artistsLine: "EIN",
    genre: "Hip-Hop / Type Beat",
    bpm: 120,
    musicKey: "-",
    youtubeUrl: "https://youtu.be/2i_PUhNLYwM",
    notionUrl: "https://app.notion.com/p/422690fa4bd7805bbb3cec24c1a409d0",
    lyrics: "Never let it go",
    downloadedFile: "파칭.mp3",
  },
  {
    id: "422690fa4bd780768bf1e333a4af3698",
    slug: "n03",
    title: "2 BOX",
    artistsLine: "EIN",
    genre: "Hip-Hop / Type Beat",
    bpm: 120,
    musicKey: "-",
    youtubeUrl: "https://youtu.be/wZVsqEG24pg",
    notionUrl: "https://app.notion.com/p/2-BOX-422690fa4bd780768bf1e333a4af3698",
    lyrics: "섣불리하기엔 toxic as AS Step Girl\n2 BOXing 그 때 봤던\n그때봤던\nguess who",
    downloadedFile: "2 BOX.mp3",
  },
  {
    id: "422690fa4bd7800388d7f1f41c2632f2",
    slug: "n04",
    title: "SONIC",
    artistsLine: "EIN",
    genre: "Hip-Hop / Type Beat",
    bpm: 120,
    musicKey: "-",
    youtubeUrl: "https://youtu.be/fKArK2vkQkA",
    notionUrl: "https://app.notion.com/p/SONIC-422690fa4bd7800388d7f1f41c2632f2",
    lyrics: "공짜로 푸는게 아까운\n애니타임\nget am",
    downloadedFile: "SONIC.mp3",
  },
  {
    id: "422690fa4bd780118dd2c34b8563f033",
    slug: "n05",
    title: "RED 리클라이너",
    artistsLine: "EIN",
    genre: "Hip-Hop / Type Beat",
    bpm: 120,
    musicKey: "-",
    youtubeUrl: "https://youtu.be/QK3UTcZfdi0",
    notionUrl: "https://app.notion.com/p/RED-422690fa4bd780118dd2c34b8563f033",
    lyrics: "legcy",
    downloadedFile: "RED 리클라이너.mp3",
  },
  {
    id: "422690fa4bd780578c0bd041449d0dfa",
    slug: "n06",
    title: "DREAM?",
    artistsLine: "EIN",
    genre: "Hip-Hop / Type Beat",
    bpm: 120,
    musicKey: "-",
    youtubeUrl: "https://youtu.be/SwMMOSbEgBU",
    notionUrl: "https://app.notion.com/p/DREAM-422690fa4bd780578c0bd041449d0dfa",
    lyrics: "",
    downloadedFile: "DREAM_.mp3",
  },
  {
    id: "3b1690fa4bd78034bc5be2060c4f11ad",
    slug: "n07",
    title: "Karma",
    artistsLine: "EIN, katari",
    genre: "Hip-Hop / Type Beat",
    bpm: 120,
    musicKey: "-",
    youtubeUrl: "",
    audioUrl: "",
    notionUrl: "https://app.notion.com/p/minuum/Karma-3b1690fa4bd78034bc5be2060c4f11ad",
    lyrics:
      "come on\ncome on\n\n판판이 차려진 식사\nkarma\n만들어 씨앗\n살아니길 기약\n어쩜 2026 나는 Jeremiah\ngotta send to beyond\n잘게 썰어줘, feed ya\n올테면 just see ya\neneny y'all\n\n\n기압\n시향\n시합\n피하지",
    downloadedFile: "Karma.mp3",
  },
];
