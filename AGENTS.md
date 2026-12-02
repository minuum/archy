# archy — Project Context

> `oc-mentoring`에서 분리된 **EIN 개인 음악 아카이브 & SoundCloud 업로드 툴** (Next.js 16 + Docker + Firebase Storage)

## 1. 주요 구조
- **메인 UI**: `app/page.tsx` (별칭 `/einarch`, `/original-ceremony`) → `app/original-ceremony/SoundCloudPlaylistClient.tsx`
  - **노션 트랙리스트 & 유튜브 320k 탭**: 6개 노션 작업곡(`lib/notionTracksData.ts`) 순서 변경(`↑/↓`), 인라인 편집, `localStorage` 저장, 노션/유튜브 링크 추가, `yt-dlp` + `ffmpeg` 320kbps MP3 추출·재생·다운로드
  - **Original Ceremony 본편 탭**: 외침 20주년 EIN 참여 7곡(`lib/originalCeremonyData.ts`, U-커브 정렬), 크레딧(`EIN` 선행)·태그·가사 원클릭 복붙, 320kbps MP3 및 커버 아트(`album` / `poster` / `banner`) 다운로드
- **API 라우트**:
  - `app/api/original-ceremony/audio/[slug]/route.ts`: `Original Ceremony/` 본편 7곡 스트리밍(Range 지원) 및 다운로드
  - `app/api/original-ceremony/cover/route.ts`: 커버 이미지 서빙(`KakaoTalk_Photo_2026-11-13-22-12-14.jpeg`, `cover_poster.jpg`, `cover_logo.png`)
  - `app/api/original-ceremony/notion/route.ts`: 노션 URL/ID 파싱 (`NOTION_TOKEN` 우선, 공개 페이지 `loadPageChunk` 폴백)
  - `app/api/original-ceremony/youtube/route.ts`: `yt-dlp` + `ffmpeg` (`-b:a 320k -ar 48000`) MP3 추출 후 로컬 저장 + Firebase Storage(`einarch.firebasestorage.app`) 자동 업로드 및 스트리밍

## 2. Firebase & 배포 (`Dockerfile` / Render)
- **Firebase 프로젝트**: `einarch` (`gs://einarch.firebasestorage.app`, Blaze 요금제)
- **로컬 인증**: `.env.local` + `firebase-service-account.json` (`.gitignore` / `.dockerignore`로 제외됨)
- **배포 환경변수 (Render / Cloud Run)**:
  - `FIREBASE_STORAGE_BUCKET=einarch.firebasestorage.app`
  - `FIREBASE_SERVICE_ACCOUNT_JSON` (서비스 계정 JSON 또는 base64 문자열)
  - `NOTION_TOKEN` (비공개 노션 페이지 연동용)
- **주의**: Docker 환경에서 `next/font/google` 네트워크/TLS 오류를 피하기 위해 `app/layout.tsx`는 시스템 폰트를 사용합니다.

## 3. 아티스트 랩네임 매핑 (Original Ceremony)
- 이민우 → `EIN` (모든 트랙 크레딧 최우선 배치)
- 이지연 → `Leejibye`, 김수아 → `Cucumberkim`, 이용륜 → `7297`, 안지우 → `지우 안`
- 황주호 → `katari`, 남현준 → `현준남`, 송유담 → `YD`, 양태규 → `양태규`, 문규현 → `한규현`, 최유진 → `uzinchoi`
