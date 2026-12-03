import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json(
    { ok: true, service: "archy", ts: Date.now() },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
