import { NextRequest, NextResponse } from "next/server";
import { revokeDesktopSessionsForUser, verifyDesktopSession } from "@/lib/desktop-security";

const readTrimmed = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const machineCode = readTrimmed(body.machineCode);
    const fingerprintHash = readTrimmed(body.fingerprintHash);
    const desktopSessionToken = readTrimmed(body.desktopSessionToken);
    const desktopVersion = readTrimmed(body.desktopVersion) || null;
    const reason = readTrimmed(body.reason) || "desktop_logout";

    if (!machineCode || !fingerprintHash || !desktopSessionToken) {
      return NextResponse.json(
        {
          error:
            "machineCode, fingerprintHash, and desktopSessionToken are required",
        },
        { status: 400 }
      );
    }

    const desktopSession = await verifyDesktopSession({
      token: desktopSessionToken,
      machineCode,
      fingerprintHash,
      desktopVersion,
      touchSession: false,
    });

    if (!desktopSession.ok) {
      return NextResponse.json({ error: desktopSession.error }, { status: 401 });
    }

    await revokeDesktopSessionsForUser({
      uid: desktopSession.uid,
      reason,
    });

    return NextResponse.json({ ok: true, message: "Desktop session logged out" });
  } catch (error) {
    console.error("Desktop auth logout error:", error);
    return NextResponse.json(
      { error: "Failed to logout desktop session" },
      { status: 500 }
    );
  }
}
