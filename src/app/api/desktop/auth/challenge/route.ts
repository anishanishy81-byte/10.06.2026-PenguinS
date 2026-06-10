import { NextRequest, NextResponse } from "next/server";
import { createDesktopChallenge, getRequestIp } from "@/lib/desktop-security";

const readTrimmed = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const machineCode = readTrimmed(body.machineCode);
    const fingerprintHash = readTrimmed(body.fingerprintHash);
    const desktopVersion = readTrimmed(body.desktopVersion) || null;

    if (!machineCode || !fingerprintHash) {
      return NextResponse.json(
        { error: "machineCode and fingerprintHash are required" },
        { status: 400 }
      );
    }

    const challenge = await createDesktopChallenge({
      machineCode,
      fingerprintHash,
      ipAddress: getRequestIp(request),
      desktopVersion,
    });

    return NextResponse.json({
      message: "Challenge issued",
      ...challenge,
    });
  } catch (error) {
    console.error("Desktop auth challenge error:", error);
    return NextResponse.json({ error: "Failed to issue challenge" }, { status: 500 });
  }
}
