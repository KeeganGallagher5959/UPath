import { Suspense } from "react"
import { redirect } from "next/navigation"
import { connection } from "next/server"
import { createClient } from "@/lib/supabase/server"

// from the nextjs authentication docs
async function AuthGate({ children }: { children: React.ReactNode }) {
    await connection();
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) redirect("/auth/login");
    return children;
}


export function RequireAuth({ children, fallback = null }: { children: React.ReactNode; fallback?: React.ReactNode }) {
    return (
        <Suspense fallback={fallback}>
            <AuthGate>{children}</AuthGate>
        </Suspense>
    );
}
