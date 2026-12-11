import { RequireAuth } from "@/components/require-auth"
import Home from "./home"

export default function Page() {
    return (
        <RequireAuth>
            <Home />
        </RequireAuth>
    )
}
