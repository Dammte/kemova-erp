"use client";

import { usePathname } from "next/navigation";
import { OfflineBanner } from "@/components/feedback/OfflineBanner";
import BottomBar from "@/components/shell/BottomBar";
import Sidebar from "@/components/shell/Sidebar";
import Topbar from "@/components/shell/Topbar";
import styles from "@/app/admin-layout.module.css";
import { AuthProvider, useAuth } from "./AuthProvider";
import { SessionWatch } from "./SessionWatch";
import { StartupScreen } from "./StartupScreen";

/** Pages that render without the sidebar and without a session. */
const PUBLIC_PATHS = ["/login", "/recuperar-contrasena", "/restablecer-contrasena", "/localiza"];

/** Signed-in pages made for paper: no sidebar or bars around them. */
const isPrintPage = (pathname: string) =>
  /^\/ordenes\/[^/]+\/resguardo$/.test(pathname) || /^\/envios\/[^/]+\/hoja$/.test(pathname);

function ProtectedContent({ children }: { children: React.ReactNode }) {
  const { user, loading, unreachable, refresh, logout } = useAuth();
  const pathname = usePathname();
  // Nothing from the app is rendered until the session is confirmed; a slow
  // or absent server gets a message instead of a blank page.
  if (loading || !user) return <StartupScreen unreachable={unreachable} onRetry={() => void refresh()} />;
  // First access: only the "choose a new password" screen, without the app
  // around it; any other page waits for the redirect to it.
  if (user.mustChangePassword) {
    return pathname === "/cuenta/contrasena" ? <>{children}</> : null;
  }
  if (isPrintPage(pathname)) return <>{children}</>;
  return (
    <div className={styles.adminContainer}>
      <Sidebar />
      <div className={styles.mainContent}>
        <Topbar />
        <OfflineBanner />
        <main className={styles.pageContent}>{children}</main>
      </div>
      <BottomBar />
      <SessionWatch email={user.email} onLeave={() => void logout()} />
    </div>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (PUBLIC_PATHS.includes(pathname)) return <>{children}</>;
  return (
    <AuthProvider>
      <ProtectedContent>{children}</ProtectedContent>
    </AuthProvider>
  );
}
