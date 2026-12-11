import { RequireAuth } from "@/components/require-auth"
import Settings from "./settings"

export default function Page() {
    return (
        <RequireAuth>
            <Settings />
        </RequireAuth>
    )
}
