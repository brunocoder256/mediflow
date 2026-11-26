import { NextResponse } from "next/server";
import { dispatchPendingPushNotifications } from "@/lib/push";

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "Cron is not configured" }, { status: 503 });
  const auth = req.headers.get("authorization");
  const cronHeader = req.headers.get("x-cron-secret");
  const authorized = auth === `Bearer ${secret}` || cronHeader === secret;
  if (!authorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const sent = await dispatchPendingPushNotifications(100);
    return NextResponse.json({ ok: true, sent });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Push dispatch failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
