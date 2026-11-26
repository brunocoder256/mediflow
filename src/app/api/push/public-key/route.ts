import { NextResponse } from "next/server";
import { getConfiguredVapidPublicKey } from "@/lib/push";

export async function GET() {
  const publicKey = getConfiguredVapidPublicKey();
  if (!publicKey) return NextResponse.json({ error: "Push notifications are not configured" }, { status: 503 });
  return NextResponse.json({ publicKey });
}
