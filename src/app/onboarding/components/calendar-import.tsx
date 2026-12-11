"use client"

import { useRef, useState } from "react"
import dynamic from "next/dynamic"
import { CalendarArrowUp } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

const DayCalendar = dynamic(
  () => import("@/app/home/components/day-calendar").then((module) => module.DayCalendar),
  { ssr: false },
)

type Schedule = { id: string; name: string }

export function CalendarImport({ onSubmit }: { onSubmit: (name: string) => void }) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const inFlightRef = useRef(false)
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState("Fall 2026")
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [isUploading, setIsUploading] = useState(false)
  const [isCreating, setIsCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [schedule, setSchedule] = useState<Schedule | null>(null)

  const selectFile = () => {
    setError(null)
    setCreating(false)
    fileInputRef.current?.click()
  }

  const startManualCreation = () => {
    setError(null)
    setCreating(true)
    setName("My Calendar")
    setOpen(true)
  }

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""

    if (!file) return
    if (!file.name.toLowerCase().endsWith(".ics")) {
      setError("Please choose an .ics calendar file.")
      return
    }

    setSelectedFile(file)
    setName(file.name.replace(/\.ics$/i, "") || "My Calendar")
    setOpen(true)
  }

  const commit = async () => {
    if (inFlightRef.current) return
    const trimmed = name.trim() || "My Calendar"
    if (!creating && !selectedFile) {
      setError("Choose an .ics file before submitting.")
      return
    }

    inFlightRef.current = true
    setIsUploading(!creating)
    setIsCreating(creating)
    setError(null)

    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 30_000)

    try {
      let response: Response
      if (creating) {
        response = await fetch("/api/schedules", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: trimmed }),
            signal: controller.signal,
          })
      } else {
        if (!selectedFile) {
          throw new Error("Choose an .ics file before submitting.")
        }
        const form = new FormData()
        form.append("file", selectedFile)
        form.append("name", trimmed)
        response = await fetch("/api/schedules/upload", {
          method: "POST",
          body: form,
          signal: controller.signal,
        })
      }
      const result = await response.json()

      if (!response.ok) {
        throw new Error(
          result.error ||
            (creating ? "Failed to create calendar." : "Failed to upload calendar."),
        )
      }

      const saved: Schedule = {
        id: result.schedule?.id,
        name: result.schedule?.name || trimmed,
      }

      if (!creating && schedule && schedule.id !== saved.id) {
        void fetch(`/api/schedules/${encodeURIComponent(schedule.id)}`, { method: "DELETE" })
      }

      setName(trimmed)
      setSelectedFile(null)
      setOpen(false)
      setSchedule(saved)
    } catch (uploadError) {
      setError(
        uploadError instanceof DOMException && uploadError.name === "AbortError"
          ? `${creating ? "Creation" : "Upload"} timed out. Please try again.`
          : uploadError instanceof Error
            ? uploadError.message
            : creating
              ? "Failed to create calendar."
              : "Failed to upload calendar.",
      )
    } finally {
      window.clearTimeout(timeout)
      inFlightRef.current = false
      setIsUploading(false)
      setIsCreating(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-center text-2xl font-bold tracking-tight text-balance sm:text-3xl">
        {schedule ? "Your calendar" : "Add your calendar to get started"}
      </h1>

      <div className="flex flex-col gap-3">
        <Button
          type="button"
          variant="outline"
          onClick={selectFile}
          disabled={isUploading || isCreating}
          className="mx-auto h-12 w-full max-w-[20rem] gap-2 rounded-xl border-border text-base font-semibold text-primary"
        >
          <CalendarArrowUp className="size-5" />
          {isUploading ? "Uploading..." : schedule ? "Replace .ics" : "Import .ics"}
        </Button>
        {!schedule && (
          <Button
            type="button"
            variant="outline"
            onClick={startManualCreation}
            disabled={isUploading || isCreating}
            className="mx-auto h-12 w-full max-w-[20rem] rounded-xl text-base font-semibold"
          >
            Create a calendar manually
          </Button>
        )}
      </div>
      <input
        ref={fileInputRef}
        type="file"
        accept=".ics,text/calendar"
        onChange={handleFileChange}
        className="hidden"
        aria-label="Choose an ICS calendar file"
      />

      {error && <p className="text-center text-sm text-destructive">{error}</p>}

      <DayCalendar scheduleId={schedule?.id} calendarName={schedule?.name ?? "Calendar"} />

      {schedule && (
        <Button
          type="button"
          onClick={() => onSubmit(schedule.name)}
          disabled={isUploading || isCreating}
          className="h-12 w-full rounded-xl bg-primary text-lg font-semibold text-primary-foreground hover:bg-primary/90"
        >
          Continue
        </Button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="gap-5">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">
              {creating ? "Create a calendar" : "Name Your Calendar"}
            </DialogTitle>
          </DialogHeader>

          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void commit()
            }}
            aria-label="Calendar name"
            className="h-12 rounded-xl text-base"
          />
          {creating && (
            <p className="text-sm text-muted-foreground">
              You can add events to your calendar after it’s created.
            </p>
          )}

          <Button
            type="button"
            onClick={() => void commit()}
            disabled={isUploading || isCreating || !name.trim()}
            className="h-12 w-full rounded-xl bg-primary text-lg font-semibold text-primary-foreground hover:bg-primary/90"
          >
            {isCreating ? "Creating..." : isUploading ? "Uploading..." : creating ? "Create calendar" : "Import calendar"}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  )
}
