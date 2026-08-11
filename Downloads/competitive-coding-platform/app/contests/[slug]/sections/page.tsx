"use client"

import { use, useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Navbar } from "@/components/ui/navbar"
import { Footer } from "@/components/ui/footer"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { AuthGuard } from "@/components/admin-guard"
import { ArrowLeft, Brain, Code2, Cpu, Clock, CheckCircle2, Loader2, AlertTriangle } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  examApi,
  ApiError,
  SECTION_LABELS,
  type ContestSectionKind,
  type ExamPaper,
  type ExamSectionSummary,
} from "@/lib/api"

const ICONS: Record<ContestSectionKind, typeof Code2> = {
  CODING: Code2,
  APTITUDE: Brain,
  TECHNICAL: Cpu,
}

export default function ContestSectionsPageWrapper({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  return (
    <AuthGuard>
      <ContestSectionsPage slug={slug} />
    </AuthGuard>
  )
}

function ContestSectionsPage({ slug }: { slug: string }) {
  const [paper, setPaper] = useState<ExamPaper | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    examApi
      .paper(slug)
      .then(setPaper)
      .catch((e) => setError(e instanceof ApiError ? e.message : "Could not load this contest"))
      .finally(() => setLoading(false))
  }, [slug])

  if (loading) {
    return (
      <Shell>
        <div className="flex justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </Shell>
    )
  }

  if (error || !paper) {
    return (
      <Shell>
        <div className="py-20 text-center">
          <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-warning" />
          <p className="text-foreground">{error ?? "Contest not found"}</p>
        </div>
      </Shell>
    )
  }

  const ended = new Date(paper.contest.endTime).getTime() <= Date.now()
  const notStarted = new Date(paper.contest.startTime).getTime() > Date.now()

  return (
    <Shell>
      <Link href={`/contests/${slug}`} className="mb-6 inline-block">
        <Button variant="ghost" size="sm">
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back to contest
        </Button>
      </Link>

      <h1 className="text-2xl font-bold text-foreground">{paper.contest.title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {paper.sections.length} section{paper.sections.length === 1 ? "" : "s"}. Attempt them in any order — you
        do not have to sit them all.
      </p>

      {notStarted && (
        <p className="mt-4 rounded-md border border-warning/30 bg-warning/10 p-3 text-sm text-warning">
          This contest has not started yet.
        </p>
      )}
      {ended && (
        <p className="mt-4 rounded-md border border-border bg-card p-3 text-sm text-muted-foreground">
          This contest has ended.
        </p>
      )}

      <div className="mt-6 space-y-4">
        {paper.sections.length === 0 && (
          <p className="py-10 text-center text-sm text-muted-foreground">
            No sections have been set up for this contest.
          </p>
        )}
        {paper.sections.map((section) => (
          <SectionCard key={section.id} slug={slug} section={section} locked={ended || notStarted} />
        ))}
      </div>
    </Shell>
  )
}

function SectionCard({
  slug,
  section,
  locked,
}: {
  slug: string
  section: ExamSectionSummary
  locked: boolean
}) {
  const router = useRouter()
  const [entering, setEntering] = useState(false)
  const Icon = ICONS[section.kind]

  const done = section.status === "COMPLETED" || section.status === "TIMED_OUT"
  const isCoding = section.kind === "CODING"

  const enter = async () => {
    if (isCoding) {
      router.push(`/contests/${slug}/arena`)
      return
    }
    setEntering(true)
    try {
      // Opening here (rather than on the paper page) means the clock only starts
      // on a deliberate click, and any guard failure is reported before the
      // student is dropped into an exam screen.
      await examApi.openSection(slug, section.kind)
      router.push(`/contests/${slug}/sections/${section.kind}`)
    } catch (e) {
      setEntering(false)
      toast.error(e instanceof ApiError ? e.message : "Could not open this section")
    }
  }

  return (
    <Card className={cn("border-border bg-card", done && "opacity-90")}>
      <CardHeader className="flex flex-row items-center gap-4 space-y-0">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
          <Icon className="h-5 w-5 text-primary" />
        </div>
        <div className="min-w-0 flex-1">
          <CardTitle className="text-foreground">{section.title || SECTION_LABELS[section.kind]}</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            {isCoding
              ? `${section.problemCount} problem${section.problemCount === 1 ? "" : "s"}`
              : `${section.questionCount} question${section.questionCount === 1 ? "" : "s"}`}
            {" · "}
            {section.totalMarks} marks
            {" · "}
            {section.durationMinutes ? `${section.durationMinutes} min` : "whole contest window"}
          </p>
        </div>
        {done ? (
          <Badge variant="outline" className="border-success/30 bg-success/10 text-success">
            <CheckCircle2 className="mr-1 h-3 w-3" />
            {section.status === "TIMED_OUT" ? "Timed out" : "Submitted"}
          </Badge>
        ) : section.status === "IN_PROGRESS" ? (
          <Badge variant="outline" className="border-warning/30 bg-warning/10 text-warning">
            <Clock className="mr-1 h-3 w-3" />
            In progress
          </Badge>
        ) : null}
      </CardHeader>

      <CardContent className="flex flex-wrap items-center justify-between gap-3">
        {section.instructions ? (
          <p className="min-w-0 flex-1 text-sm text-muted-foreground">{section.instructions}</p>
        ) : (
          <span className="flex-1" />
        )}

        {done ? (
          <p className="text-sm text-foreground">
            Scored <span className="font-bold">{section.score ?? 0}</span> / {section.totalMarks}
          </p>
        ) : (
          <Button onClick={enter} disabled={locked || entering}>
            {entering && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {section.status === "IN_PROGRESS" ? "Resume" : "Start"} {SECTION_LABELS[section.kind]}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="flex-1 pt-16">
        <div className="mx-auto max-w-3xl px-4 py-8 lg:px-6">{children}</div>
      </main>
      <Footer />
    </div>
  )
}
