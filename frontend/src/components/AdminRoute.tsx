import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { appDataApi } from "@/lib/app-data-api";

const AdminRoute = ({ children }: { children: React.ReactNode }) => {
  const [state, setState] = useState<"loading" | "ok" | "deny" | "unauthenticated">("loading");

  useEffect(() => {
    const check = async (activeSession?: Awaited<ReturnType<typeof supabase.auth.getSession>>["data"]["session"]) => {
      const session = activeSession === undefined
        ? (await supabase.auth.getSession()).data.session
        : activeSession;
      if (!session?.user) {
        setState("unauthenticated");
        return;
      }
      try {
        const roles = await appDataApi.roles.mine();
        setState(roles.includes("admin") ? "ok" : "deny");
      } catch (error) {
        console.error("Could not verify admin access:", error);
        setState("deny");
      }
    };

    check(session);

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        setState("unauthenticated");
      } else {
        check();
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  if (state === "loading") {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="font-mono text-sm text-muted-foreground">Verifying access…</p>
      </div>
    );
  }

  // Not logged in → go to login page
  if (state === "unauthenticated") {
    return <Navigate to="/admin/login" replace />;
  }

  // Logged in but not an admin → go to home, not the login screen
  if (state === "deny") {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
};

export default AdminRoute;
