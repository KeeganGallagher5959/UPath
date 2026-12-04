"use client"

import * as React from "react"
import { Accessibility, PersonStanding } from "lucide-react"
import { useTheme } from "next-themes"
import { cn } from "cn"

import { BrandLockup } from "@/components/brand"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import { TRANSPORT, type TransportMode } from "@/lib"

const THEMES = [
  { value: "light", label: "Light", swatch: "#ffffff" },
  { value: "dark", label: "Dark", swatch: "#1f2d3d" },
  { value: "system", label: "System", swatch: "linear-gradient(135deg, #ffffff 50%, #1f2d3d 50%)" },
] as const

type PreferenceKey = "wheelchair" | "alerts" | "push"

const PREFERENCES: {
  key: PreferenceKey
  label: string
  icon: React.ElementType
}[] = [
  { key: "wheelchair", label: "Wheelchair-accessible routes", icon: Accessibility },
  { key: "alerts", label: "Leave-for-class alerts", icon: PersonStanding },
  { key: "push", label: "Push notifications", icon: PersonStanding },
]

/** Step 2 of onboarding — transport mode, theme, and accessibility prefs. */
export function Preferences({ onContinue }: { onContinue: () => void }) {
  const { setTheme: applyTheme } = useTheme()
  const [transport, setTransport] = React.useState<TransportMode>("foot")
  const [theme, setTheme] = React.useState<(typeof THEMES)[number]["value"]>("system")
  const [prefs, setPrefs] = React.useState<Record<PreferenceKey, boolean>>({
    wheelchair: false,
    alerts: true,
    push: true,
  })

  // Save the choices to the profile. If saving fails, still continue:
  // everything here can be changed later in Settings.
  const save = async () => {
    try {
      await fetch("/api/profiles", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          theme,
          mode: transport,
          access: prefs.wheelchair,
          class_alerts: prefs.alerts,
          push_notifications: prefs.push,
        }),
      })
    } catch {
      // ignore, see above
    }
    onContinue()
  }

  return (
    <div className="flex flex-col gap-7">
      <BrandLockup markClassName="size-8" />

      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Let&rsquo;s Get to Know You</h1>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">Transport</h2>
        <div className="grid grid-cols-2 gap-3">
          {TRANSPORT.map(({ value, label, icon: Icon }) => {
            const selected = transport === value
            return (
              <Button
                key={value}
                type="button"
                variant="outline"
                aria-pressed={selected}
                onClick={() => setTransport(value)}
                className={cn(
                  "h-auto min-h-16 justify-start gap-3 rounded-xl px-4 py-3 text-left text-base font-semibold whitespace-normal",
                  selected
                    ? "border-primary text-primary ring-1 ring-primary hover:bg-primary/5 hover:text-primary"
                    : "text-foreground"
                )}
              >
                <Icon className="size-6 shrink-0" />
                <span className="text-pretty">{label}</span>
              </Button>
            )
          })}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">Themes</h2>
        <div className="flex gap-4">
          {THEMES.map(({ value, label, swatch }) => {
            const selected = theme === value
            return (
              <button
                key={value}
                type="button"
                aria-label={label}
                aria-pressed={selected}
                onClick={() => {
                  setTheme(value)
                  applyTheme(value) // switch the app now, not only after Settings
                }}
                style={{ background: swatch }}
                className={cn(
                  "size-14 rounded-xl border border-border shadow-xs transition-all outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  selected && "ring-2 ring-primary ring-offset-2 ring-offset-background"
                )}
              />
            )
          })}
        </div>
      </section>

      <section className="flex flex-col">
        {PREFERENCES.map(({ key, label, icon: Icon }, i) => (
          <React.Fragment key={key}>
            {i > 0 && <Separator className="my-1" />}
            <div className="flex items-center justify-between gap-4 py-3">
              <Label
                htmlFor={`pref-${key}`}
                className="gap-3 text-base font-semibold text-foreground"
              >
                <Icon className="size-5 text-muted-foreground" />
                {label}
              </Label>
              <Switch
                id={`pref-${key}`}
                checked={prefs[key]}
                onCheckedChange={(checked: boolean) =>
                  setPrefs((prev) => ({ ...prev, [key]: checked }))
                }
              />
            </div>
          </React.Fragment>
        ))}
      </section>

      <Button
        type="button"
        onClick={() => void save()}
        className="h-12 w-full rounded-xl bg-primary text-lg font-semibold text-primary-foreground hover:bg-primary/90"
      >
        Continue
      </Button>
    </div>
  )
}
