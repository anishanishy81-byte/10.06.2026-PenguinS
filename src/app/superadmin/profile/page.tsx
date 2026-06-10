"use client";

import { useAuth } from "@/lib/auth-context";
import { auth } from "@/lib/firebase";
import { ROOT_SUPERADMIN_EMAIL } from "@/lib/superadmin-security";
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
} from "firebase/auth";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

export default function SuperadminProfilePage() {
  const { user, profile, loading } = useAuth();
  const router = useRouter();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");

  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [profileSuccess, setProfileSuccess] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [passwordSuccess, setPasswordSuccess] = useState("");

  const isRootController = useMemo(
    () => (profile?.email || "").trim().toLowerCase() === ROOT_SUPERADMIN_EMAIL,
    [profile?.email]
  );

  useEffect(() => {
    if (loading) return;
    if (!user || !profile) {
      router.replace("/login");
      return;
    }
    if (profile.role !== "SUPERADMIN") {
      router.replace("/dashboard");
      return;
    }

    setName(profile.name || "");
    setEmail(profile.email || "");
  }, [loading, profile, router, user]);

  const handleProfileSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user) return;

    setSavingProfile(true);
    setProfileError("");
    setProfileSuccess("");

    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/auth/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name, email }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to update profile");
      }

      await auth.currentUser?.getIdToken(true);
      setProfileSuccess("Profile updated successfully.");
    } catch (err: unknown) {
      setProfileError(err instanceof Error ? err.message : "Failed to update profile");
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordChange = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user || !user.email) return;

    setPasswordError("");
    setPasswordSuccess("");

    if (newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError("New password and confirm password do not match.");
      return;
    }

    setSavingPassword(true);

    try {
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, credential);
      await updatePassword(user, newPassword);

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordSuccess("Password changed successfully.");
    } catch (err: unknown) {
      setPasswordError(err instanceof Error ? err.message : "Failed to change password.");
    } finally {
      setSavingPassword(false);
    }
  };

  if (loading || !profile) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="animate-pulse text-slate-700 text-xl">Loading...</div>
      </div>
    );
  }

  if (profile.role !== "SUPERADMIN") {
    return null;
  }

  return (
    <div className="profile-theme p-4 sm:p-8 bg-white min-h-screen">
      <div className="mb-6">
        <h1 className="text-3xl font-bold text-slate-900">Superadmin Profile</h1>
        <p className="text-slate-600 mt-1">
          Configure your security details, profile info, and password.
        </p>
      </div>

      <section className="mb-6 rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-slate-300">Role: SUPERADMIN</span>
          {isRootController && (
            <span className="text-[11px] px-2 py-0.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 text-emerald-300">
              Root Controller
            </span>
          )}
        </div>
        <p className="text-xs text-slate-500 mt-2">
          Root controller email: {ROOT_SUPERADMIN_EMAIL}
        </p>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
          <h2 className="text-lg font-semibold text-white mb-4">Edit Details</h2>

          {profileError && (
            <div className="mb-4 p-3 rounded-lg bg-red-900/40 border border-red-500/40 text-red-300 text-sm">
              {profileError}
            </div>
          )}
          {profileSuccess && (
            <div className="mb-4 p-3 rounded-lg bg-emerald-900/40 border border-emerald-500/40 text-emerald-300 text-sm">
              {profileSuccess}
            </div>
          )}

          <form onSubmit={handleProfileSave} className="space-y-4">
            <div>
              <label className="block text-sm text-slate-300 mb-2">Full Name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100"
              />
            </div>
            <div>
              <label className="block text-sm text-slate-300 mb-2">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={savingProfile}
              className="w-full bg-slate-900 hover:bg-slate-700 disabled:bg-slate-400 text-white px-4 py-2 rounded-lg text-sm font-semibold"
            >
              {savingProfile ? "Saving..." : "Save Profile"}
            </button>
          </form>
        </section>

        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
          <h2 className="text-lg font-semibold text-white mb-4">Change Password</h2>

          {passwordError && (
            <div className="mb-4 p-3 rounded-lg bg-red-900/40 border border-red-500/40 text-red-300 text-sm">
              {passwordError}
            </div>
          )}
          {passwordSuccess && (
            <div className="mb-4 p-3 rounded-lg bg-emerald-900/40 border border-emerald-500/40 text-emerald-300 text-sm">
              {passwordSuccess}
            </div>
          )}

          <form onSubmit={handlePasswordChange} className="space-y-4">
            <div>
              <label className="block text-sm text-slate-300 mb-2">Current Password</label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100"
              />
            </div>
            <div>
              <label className="block text-sm text-slate-300 mb-2">New Password</label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={8}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100"
              />
            </div>
            <div>
              <label className="block text-sm text-slate-300 mb-2">Confirm New Password</label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={8}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={savingPassword}
              className="w-full bg-slate-900 hover:bg-slate-700 disabled:bg-slate-400 text-white px-4 py-2 rounded-lg text-sm font-semibold"
            >
              {savingPassword ? "Updating..." : "Change Password"}
            </button>
          </form>
        </section>
      </div>

      <style jsx global>{`
        .profile-theme .bg-slate-900,
        .profile-theme .bg-slate-800 {
          background-color: #ffffff !important;
        }

        .profile-theme .border-slate-800,
        .profile-theme .border-slate-700,
        .profile-theme .border-slate-600 {
          border-color: #e2e8f0 !important;
        }

        .profile-theme .text-white,
        .profile-theme .text-slate-100 {
          color: #0f172a !important;
        }

        .profile-theme .text-slate-200,
        .profile-theme .text-slate-300,
        .profile-theme .text-slate-400 {
          color: #475569 !important;
        }

        .profile-theme .text-slate-500 {
          color: #64748b !important;
        }

        .profile-theme .text-emerald-300 {
          color: #047857 !important;
        }

        .profile-theme .text-red-300 {
          color: #b91c1c !important;
        }

        .profile-theme .bg-red-900\/40 {
          background-color: #fef2f2 !important;
        }

        .profile-theme .bg-emerald-900\/40,
        .profile-theme .bg-emerald-500\/10 {
          background-color: #ecfdf5 !important;
        }

        .profile-theme .border-red-500\/40 {
          border-color: #fecaca !important;
        }

        .profile-theme .border-emerald-500\/40 {
          border-color: #a7f3d0 !important;
        }

        .profile-theme input,
        .profile-theme select,
        .profile-theme textarea {
          color: #0f172a !important;
          background-color: #f8fafc !important;
        }

        .profile-theme input::placeholder,
        .profile-theme textarea::placeholder {
          color: #94a3b8 !important;
        }

        .profile-theme select option {
          color: #0f172a;
          background-color: #ffffff;
        }

        .profile-theme input:-webkit-autofill,
        .profile-theme input:-webkit-autofill:hover,
        .profile-theme input:-webkit-autofill:focus,
        .profile-theme textarea:-webkit-autofill,
        .profile-theme select:-webkit-autofill {
          -webkit-text-fill-color: #0f172a !important;
          -webkit-box-shadow: 0 0 0px 1000px #f8fafc inset !important;
          transition: background-color 9999s ease-out 0s;
        }

        .profile-theme button.bg-white,
        .profile-theme button.bg-slate-50,
        .profile-theme button.bg-slate-100 {
          border: 1px solid #0f172a !important;
        }
      `}</style>
    </div>
  );
}
