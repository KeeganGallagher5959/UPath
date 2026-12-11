import { RequireAuth } from "@/components/require-auth"
import Onboarding from "./onboarding"

export default function Page() {
    return (
        <RequireAuth>
            <Onboarding />
        </RequireAuth>
    )
}
