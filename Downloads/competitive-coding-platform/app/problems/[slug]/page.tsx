"use client"

import { useCallback, useEffect, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import Link from "next/link"
import { toast } from "sonner"
import { Navbar } from "@/components/ui/navbar"
import { Button } from "@/components/ui/button"
import { ProblemPanel } from "@/components/workspace/problem-panel"
import { CodeEditor } from "@/components/workspace/code-editor"
import { ResultDrawer } from "@/components/workspace/result-drawer"
import { AiAssistantPanel } from "@/components/assessment/ai-assistant-panel"
import { PromptWorkspace } from "@/components/assessment/prompt-workspace"
import { ArrowLeft, Bot, Maximize2, Minimize2, Layout, Loader2 } from "lucide-react"
import { useProblemStore } from "@/lib/stores/problem-store"
import { LANGUAGES, useWorkspaceStore } from "@/lib/stores/workspace-store"
import { useAuthStore } from "@/lib/stores/auth-store"
import { AuthGuard } from "@/components/admin-guard"
import { useIsMobile } from "@/hooks/use-mobile"
import { submissionsApi, type SubmissionSummary } from "@/lib/api"

export default function ProblemWorkspaceWrapper() {
  return (
    <AuthGuard>
      <ProblemWorkspace />
    </AuthGuard>
  )
}

function ProblemWorkspace() {
  const params = useParams()
  const router = useRouter()
  const slug = params.slug as string

  const { detail: problem, detailLoading, detailError, fetchProblem } = useProblemStore()
  const token = useAuthStore((s) => s.token)
  const user = useAuthStore((s) => s.user)
  const hydrated = useAuthStore((s) => s.hydrated)

  const {
    language,
    isRunning,
    isSubmitting,
    result,
    resultOpen,
    setLanguage,
    getCode,
    setCode,
    resetCode,
    runCode,
    runSamples,
    submitCode,
    closeResult,
    setScope,
  } = useWorkspaceStore()

  const [splitPosition, setSplitPosition] = useState(45)
  const isMobile = useIsMobile()
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [assistantOpen, setAssistantOpen] = useState(true)
  const [mySubmissions, setMySubmissions] = useState<SubmissionSummary[]>([])
  const [submissionsLoading, setSubmissionsLoading] = useState(false)

  // Practice scope: per user, no contest. Keeps playground drafts out of any
  // contest editor, and off other accounts on a shared machine.
  useEffect(() => {
    setScope(user?.id, null)
  }, [setScope, user?.id])

  // subscribing to drafts keeps `getCode` output fresh across edits
  const drafts = useWorkspaceStore((s) => s.drafts)
  const code = getCode(slug)
  void drafts
  const isPromptProblem = problem?.type === "PROMPT_ENGINEERING"
  const isAiAssistedProblem = problem?.type === "AI_ASSISTED"

  useEffect(() => {
    setAssistantOpen(true)
    setSplitPosition(isAiAssistedProblem ? 32 : 45)
  }, [problem?.id, isAiAssistedProblem])

  // Standalone problem pages share the persisted workspace store with the
  // legacy editor, so its last-used language can otherwise make every new
  // AI-assisted problem open as Python. Prefer the problem's supplied starter
  // language (and seed the corresponding code once) when the page changes.
  useEffect(() => {
    if (!problem || isPromptProblem) return
    const starter = problem.starterCode
    const starterRecord = starter && typeof starter === "object" ? starter : null
    const languageFromStarter = starterRecord
      ? Object.keys(starterRecord).find((value) => LANGUAGES.some((candidate) => candidate.value === value))
      : null
    const languageFromTag = problem.tags
      ?.map((tag) => tag.toLowerCase())
      .map((tag) => LANGUAGES.find((candidate) => tag === candidate.value || tag === candidate.label.toLowerCase()))
      .find(Boolean)?.value
    // A single starter string is intentionally language-neutral. Seed it into
    // the candidate's active language; a language map prefers its first
    // supported entry and can therefore be imported for every Judge0 language.
    const preferredLanguage = languageFromStarter || languageFromTag || language

    setLanguage(preferredLanguage)
    const initialCode = starterRecord?.[preferredLanguage] ?? (typeof starter === "string" ? starter : null)
    if (typeof initialCode === "string" && initialCode.trim()) {
      const existingDraft = useWorkspaceStore.getState().drafts[`${problem.slug}:${preferredLanguage}`]
      if (!existingDraft) setCode(problem.slug, initialCode)
    }
  // Re-run only when the problem changes. If `language` were a dependency,
  // selecting another language from a multi-language starter map would snap
  // the editor back to the map's first entry.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem?.id, problem?.slug, isPromptProblem, setCode, setLanguage])

  useEffect(() => {
    if (hydrated) fetchProblem(slug)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, hydrated])

  const loadSubmissions = useCallback(async () => {
    if (!token || !problem) return
    setSubmissionsLoading(true)
    try {
      const data = await submissionsApi.my({ problemId: problem.id, limit: 20 })
      setMySubmissions(data.submissions)
    } catch {
      // non-critical
    } finally {
      setSubmissionsLoading(false)
    }
  }, [token, problem])

  useEffect(() => {
    loadSubmissions()
  }, [loadSubmissions])

  const requireAuth = (): boolean => {
    if (!token) {
      toast.error("Please sign in to run or submit code")
      router.push(`/login?redirect=/problems/${slug}`)
      return false
    }
    return true
  }

  const handleRun = async (customStdin?: string) => {
    if (!requireAuth() || !problem) return
    // No custom input → run against ALL visible sample cases with pass/fail.
    // Custom input → single run against exactly that stdin.
    if (customStdin === undefined) {
      await runSamples(slug, problem.id)
    } else {
      await runCode(slug, customStdin)
    }
  }

  const handleSubmit = async () => {
    if (!requireAuth() || !problem) return
    const verdict = await submitCode(slug, problem.id)
    if (verdict) {
      if (verdict.status === "ACCEPTED") {
        toast.success("Accepted! Great job 🎉")
      }
      loadSubmissions()
    }
  }

  if (!hydrated || detailLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (detailError || !problem) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background">
        <div className="text-center">
          <div className="mb-4 text-6xl">404</div>
          <h1 className="mb-2 text-2xl font-bold text-foreground">Problem not found</h1>
          <p className="mb-6 text-muted-foreground">
            {detailError || "This problem seems to have vanished into the void."}
          </p>
          <Link href="/problems">
            <Button>Back to Problems</Button>
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-screen flex-col bg-background">
      {!isFullscreen && <Navbar />}
      {!isFullscreen && <div className="h-20" />}

      {/* Workspace Header */}
      <div className="flex items-center justify-between border-b border-border/50 bg-card/30 px-4 py-2">
        <div className="flex items-center gap-4">
          <Link href="/problems">
            <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground">
              <ArrowLeft className="mr-2 h-4 w-4" />
              <span className="hidden sm:inline">Problems</span>
            </Button>
          </Link>

          <div className="h-5 w-px bg-border/50" />

          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-foreground">{problem.title}</span>
            <span
              className={`rounded px-2 py-0.5 text-xs font-medium ${
                problem.difficulty === "EASY"
                  ? "bg-success/10 text-success"
                  : problem.difficulty === "MEDIUM"
                    ? "bg-warning/10 text-warning"
                    : "bg-destructive/10 text-destructive"
              }`}
            >
              {problem.difficulty}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setSplitPosition(isAiAssistedProblem ? 32 : 45)}
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
            aria-label="Reset layout"
          >
            <Layout className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setIsFullscreen(!isFullscreen)}
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
            aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      {/* Split Workspace — side-by-side on desktop, stacked on mobile */}
      <div className="relative flex flex-1 flex-col overflow-hidden md:flex-row">
        {/* Problem Panel */}
        <div
          className="h-[45%] shrink-0 overflow-hidden border-b border-border/50 md:h-auto md:shrink md:border-b-0"
          style={isMobile ? undefined : { width: `${splitPosition}%` }}
        >
          <ProblemPanel
            problem={problem}
            submissions={mySubmissions}
            submissionsLoading={submissionsLoading}
            isLoggedIn={!!token}
          />
        </div>

        {/* Resize Handle (desktop only) */}
        <div
          className="group relative hidden w-1 cursor-col-resize bg-border/30 transition-colors hover:bg-primary md:block"
          onMouseDown={(e) => {
            e.preventDefault()
            const startX = e.clientX
            const startPosition = splitPosition

            const handleMouseMove = (e: MouseEvent) => {
              const delta = e.clientX - startX
              const containerWidth = window.innerWidth
              const newPosition = startPosition + (delta / containerWidth) * 100
              setSplitPosition(Math.min(Math.max(newPosition, 20), 80))
            }

            const handleMouseUp = () => {
              document.removeEventListener("mousemove", handleMouseMove)
              document.removeEventListener("mouseup", handleMouseUp)
            }

            document.addEventListener("mousemove", handleMouseMove)
            document.addEventListener("mouseup", handleMouseUp)
          }}
        >
          <div className="absolute inset-y-0 -left-1 -right-1" />
        </div>

        {/* Type-specific workspace. Prompt questions should never open as a
            Python editor, and AI-assisted coding keeps the assistant visible
            beside the editor on the standalone practice route as well as in
            the assessment arena. */}
        <div
          className="relative flex-1 overflow-hidden"
          style={isMobile ? undefined : { width: `${100 - splitPosition}%` }}
        >
          {isPromptProblem ? (
            <PromptWorkspace problem={problem} />
          ) : (
            <div className={isAiAssistedProblem
              ? "flex h-full min-h-0 flex-col overflow-y-auto md:flex-row md:overflow-hidden"
              : "flex h-full min-h-0 flex-col overflow-hidden"}>
              <div className={isAiAssistedProblem
                ? "h-[55vh] min-h-[420px] shrink-0 overflow-hidden md:h-full md:min-h-0 md:flex-1"
                : "min-h-0 flex-1 overflow-hidden"}>
                <CodeEditor
                  code={code}
                  language={language}
                  onCodeChange={(next) => setCode(slug, next)}
                  onLanguageChange={setLanguage}
                  onReset={() => resetCode(slug)}
                  onRun={handleRun}
                  onSubmit={handleSubmit}
                  isRunning={isRunning}
                  isSubmitting={isSubmitting}
                />
              </div>

              {isAiAssistedProblem && (
                assistantOpen ? (
                  <div className="min-h-[360px] shrink-0 overflow-hidden border-t border-border/50 p-3 md:h-full md:min-h-0 md:w-[40%] md:min-w-[340px] md:max-w-[520px] md:border-l md:border-t-0">
                    <AiAssistantPanel problem={problem} currentCode={code} onCollapse={() => setAssistantOpen(false)} />
                  </div>
                ) : (
                  <div className="min-h-[72px] shrink-0 overflow-hidden border-t border-border/50 p-2 md:h-full md:min-h-0 md:w-12 md:border-l md:border-t-0">
                    <button type="button" onClick={() => setAssistantOpen(true)} aria-label="Show AI assistant" className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-xl border border-violet-500/30 bg-violet-500/[0.08] text-violet-300 transition-colors hover:border-violet-400/60 hover:bg-violet-500/15">
                      <Bot className="h-4 w-4" />
                      <span className="text-[10px] font-medium md:[writing-mode:vertical-rl]">AI assistant</span>
                    </button>
                  </div>
                )
              )}

              {/* Result Drawer */}
              <ResultDrawer isOpen={resultOpen} onClose={closeResult} result={result} />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
