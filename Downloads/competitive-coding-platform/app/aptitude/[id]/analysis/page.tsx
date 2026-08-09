"use client"

import { useState, useEffect, use } from "react"
import Link from "next/link"
import { Navbar } from "@/components/ui/navbar"
import { Footer } from "@/components/ui/footer"
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  MinusCircle,
  Clock,
  Award,
  Target,
  TrendingUp,
  ChevronDown,
  ChevronUp,
  Brain,
  Lightbulb,
} from "lucide-react"
import { ProtectedImage } from "@/components/media/protected-image"

interface AnalysisOption {
  id: string
  optionKey: string
  optionText: string
  isCorrect: boolean
  orderIndex: number
  imageMediaId?: string | null
  imageUrl?: string | null
}

interface AnalysisQuestion {
  id: string
  title: string
  questionText: string
  category: string
  difficulty: string
  points: number
  negativePoints: number
  explanation: string | null
  imageMediaId: string | null
  options: AnalysisOption[]
  selectedOptionId: string | null
  isCorrect: boolean | null
  marksAwarded: number
}

interface AnalysisData {
  test: {
    id: string
    title: string
    slug: string
    totalMarks: number
    durationMinutes: number
  }
  attempt: {
    id: string
    score: number
    correctAnswers: number
    wrongAnswers: number
    unanswered: number
    totalQuestions: number
    completedAt: string
    createdAt: string
  }
  questions: AnalysisQuestion[]
}

export default function AptitudeAnalysisPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params)
  const testId = resolvedParams.id

  const [data, setData] = useState<AnalysisData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [expandedQ, setExpandedQ] = useState<Set<string>>(new Set())

  useEffect(() => {
    const token = localStorage.getItem("jwt_token") || ""
    const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000"

    fetch(`${apiBase}/api/portal/aptitude/tests/${testId}/analysis`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => res.json())
      .then((res) => {
        if (res.success && res.data) {
          setData(res.data)
          // Auto-expand first 3 questions
          const first3 = res.data.questions.slice(0, 3).map((q: AnalysisQuestion) => q.id)
          setExpandedQ(new Set(first3))
        } else {
          setError(res.error || "Failed to load analysis")
        }
      })
      .catch(() => setError("Network error"))
      .finally(() => setLoading(false))
  }, [testId])

  const toggleQuestion = (qId: string) => {
    setExpandedQ((prev) => {
      const next = new Set(prev)
      if (next.has(qId)) next.delete(qId)
      else next.add(qId)
      return next
    })
  }

  const expandAll = () => {
    if (!data) return
    setExpandedQ(new Set(data.questions.map((q) => q.id)))
  }

  const collapseAll = () => {
    setExpandedQ(new Set())
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex flex-col pt-24">
        <Navbar />
        <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-12">
          <div className="space-y-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-24 rounded-xl border border-border/50 bg-card/30 animate-pulse" />
            ))}
          </div>
        </main>
      </div>
    )
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-background flex flex-col pt-24">
        <Navbar />
        <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-12">
          <Card className="border-destructive/50 bg-destructive/5 p-8 text-center">
            <XCircle className="w-12 h-12 text-destructive mx-auto mb-4 opacity-70" />
            <h2 className="text-lg font-bold text-foreground mb-2">Unable to Load Analysis</h2>
            <p className="text-sm text-muted-foreground mb-6">{error || "No data available"}</p>
            <Link href="/aptitude">
              <Button variant="outline">
                <ArrowLeft className="w-4 h-4 mr-2" />
                Back to Assessments
              </Button>
            </Link>
          </Card>
        </main>
        <Footer />
      </div>
    )
  }

  const { test, attempt, questions } = data
  const scorePercent = attempt.score > 0 && test.totalMarks > 0
    ? Math.round((attempt.score / test.totalMarks) * 100)
    : 0
  const accuracy = attempt.correctAnswers + attempt.wrongAnswers > 0
    ? Math.round((attempt.correctAnswers / (attempt.correctAnswers + attempt.wrongAnswers)) * 100)
    : 0

  const startTime = new Date(attempt.createdAt)
  const endTime = new Date(attempt.completedAt)
  const timeTakenMs = endTime.getTime() - startTime.getTime()
  const timeTakenMinutes = Math.max(1, Math.round(timeTakenMs / 60000))

  return (
    <div className="min-h-screen bg-background flex flex-col pt-24">
      <Navbar />
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-8 space-y-8">
        {/* Back Button */}
        <Link href="/aptitude" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft className="w-4 h-4" />
          Back to Assessments
        </Link>

        {/* === Header Card === */}
        <Card className="border border-border/60 overflow-hidden">
          <div className="bg-gradient-to-r from-primary/10 via-secondary/10 to-primary/5 p-6 sm:p-8">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <Brain className="w-5 h-5 text-primary" />
                  <Badge variant="outline" className="text-[10px] font-semibold uppercase tracking-wider">
                    Performance Analysis
                  </Badge>
                </div>
                <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{test.title}</h1>
                <p className="text-xs text-muted-foreground mt-1">
                  Completed on {endTime.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}
                  {" at "}
                  {endTime.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className={`text-4xl font-black tracking-tighter ${scorePercent >= 60 ? "text-emerald-400" : scorePercent >= 40 ? "text-amber-400" : "text-red-400"}`}>
                  {scorePercent}%
                </div>
              </div>
            </div>
          </div>

          {/* Stats Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-border/40">
            <div className="bg-card p-4 text-center">
              <div className="flex items-center justify-center gap-1.5 mb-1">
                <Award className="w-4 h-4 text-primary" />
                <span className="text-xs text-muted-foreground font-medium">Score</span>
              </div>
              <p className="text-xl font-extrabold text-foreground">{attempt.score}<span className="text-sm font-normal text-muted-foreground"> / {test.totalMarks}</span></p>
            </div>
            <div className="bg-card p-4 text-center">
              <div className="flex items-center justify-center gap-1.5 mb-1">
                <Target className="w-4 h-4 text-emerald-400" />
                <span className="text-xs text-muted-foreground font-medium">Accuracy</span>
              </div>
              <p className="text-xl font-extrabold text-foreground">{accuracy}%</p>
            </div>
            <div className="bg-card p-4 text-center">
              <div className="flex items-center justify-center gap-1.5 mb-1">
                <Clock className="w-4 h-4 text-amber-400" />
                <span className="text-xs text-muted-foreground font-medium">Time Taken</span>
              </div>
              <p className="text-xl font-extrabold text-foreground">{timeTakenMinutes}<span className="text-sm font-normal text-muted-foreground"> min</span></p>
            </div>
            <div className="bg-card p-4 text-center">
              <div className="flex items-center justify-center gap-1.5 mb-1">
                <TrendingUp className="w-4 h-4 text-blue-400" />
                <span className="text-xs text-muted-foreground font-medium">Breakdown</span>
              </div>
              <div className="flex items-center justify-center gap-3 text-sm font-bold">
                <span className="text-emerald-400">{attempt.correctAnswers}✓</span>
                <span className="text-red-400">{attempt.wrongAnswers}✗</span>
                <span className="text-muted-foreground">{attempt.unanswered}—</span>
              </div>
            </div>
          </div>
        </Card>

        {/* === Question Controls === */}
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold tracking-tight flex items-center gap-2">
            Question-by-Question Analysis
            <Badge variant="outline" className="text-[10px]">{questions.length} Questions</Badge>
          </h2>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" className="text-xs" onClick={expandAll}>
              Expand All
            </Button>
            <Button variant="ghost" size="sm" className="text-xs" onClick={collapseAll}>
              Collapse All
            </Button>
          </div>
        </div>

        {/* === Question Cards === */}
        <div className="space-y-3">
          {questions.map((q, idx) => {
            const isExpanded = expandedQ.has(q.id)
            const statusIcon = q.isCorrect === true
              ? <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              : q.isCorrect === false
                ? <XCircle className="w-5 h-5 text-red-400" />
                : <MinusCircle className="w-5 h-5 text-muted-foreground" />

            const statusBg = q.isCorrect === true
              ? "border-emerald-500/30 bg-emerald-500/5"
              : q.isCorrect === false
                ? "border-red-500/30 bg-red-500/5"
                : "border-border/60 bg-muted/20"

            const marksDisplay = q.marksAwarded > 0
              ? `+${q.marksAwarded}`
              : q.marksAwarded < 0
                ? `${q.marksAwarded}`
                : "0"

            const marksColor = q.marksAwarded > 0
              ? "text-emerald-400"
              : q.marksAwarded < 0
                ? "text-red-400"
                : "text-muted-foreground"

            return (
              <Card key={q.id} className={`border transition-all duration-200 ${statusBg}`}>
                {/* Collapsed Header */}
                <button
                  type="button"
                  onClick={() => toggleQuestion(q.id)}
                  className="w-full p-4 flex items-center justify-between text-left hover:bg-muted/10 transition-colors rounded-xl"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {statusIcon}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-muted-foreground">Q{idx + 1}</span>
                        <span className="text-sm font-bold text-foreground truncate">{q.title}</span>
                      </div>
                      {!isExpanded && (
                        <p className="text-xs text-muted-foreground mt-0.5 truncate max-w-lg">{q.questionText}</p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 ml-4">
                    <Badge variant="outline" className="text-[10px]">{q.category}</Badge>
                    <span className={`font-extrabold text-sm ${marksColor}`}>{marksDisplay} pts</span>
                    {isExpanded ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
                  </div>
                </button>

                {/* Expanded Body */}
                {isExpanded && (
                  <CardContent className="pt-0 pb-5 px-5 space-y-4">
                    {/* Question Text */}
                    <div className="pl-8 border-l-2 border-border/50">
                      <p className="text-sm text-foreground leading-relaxed whitespace-pre-wrap">{q.questionText}</p>
                    </div>

                    {/* Options */}
                    <div className="grid gap-2 pl-0 sm:pl-8">
                      {q.options.map((opt) => {
                        const isSelected = opt.id === q.selectedOptionId
                        const isCorrectOpt = Boolean(opt.isCorrect)

                        let optBg = "bg-card/60 border-border/40"
                        let optIcon = null
                        let optLabel = ""

                        if (isCorrectOpt && isSelected) {
                          optBg = "bg-emerald-500/10 border-emerald-500/50 ring-1 ring-emerald-500/20"
                          optIcon = <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          optLabel = "Your Answer (Correct)"
                        } else if (isCorrectOpt && !isSelected) {
                          optBg = "bg-emerald-500/10 border-emerald-500/40"
                          optIcon = <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          optLabel = "Correct Answer"
                        } else if (!isCorrectOpt && isSelected) {
                          optBg = "bg-red-500/10 border-red-500/50 ring-1 ring-red-500/20"
                          optIcon = <XCircle className="w-4 h-4 text-red-400 shrink-0" />
                          optLabel = "Your Answer (Incorrect)"
                        }

                        return (
                          <div
                            key={opt.id}
                            className={`p-3 rounded-lg border flex items-center gap-3 text-sm transition-all ${optBg}`}
                          >
                            <span className="font-bold text-muted-foreground w-6 text-center shrink-0">{opt.optionKey}.</span>
                            {optIcon}
                            <div className="flex-1 flex flex-col sm:flex-row sm:items-center gap-3">
                              <span className={isSelected || isCorrectOpt ? "font-semibold text-foreground" : "text-muted-foreground"}>
                                {opt.optionText}
                              </span>
                              {(opt.imageMediaId || opt.imageUrl) && (
                                <div className="relative max-w-xs overflow-hidden rounded-lg border border-border/60 bg-muted/30 p-1.5 shadow-xs">
                                  <ProtectedImage
                                    mediaId={opt.imageMediaId}
                                    fallbackUrl={opt.imageUrl}
                                    alt={`Option ${opt.optionKey} Diagram`}
                                    className="max-h-36 w-auto object-contain rounded-md"
                                  />
                                </div>
                              )}
                            </div>
                            {optLabel && (
                              <Badge
                                variant="outline"
                                className={`text-[9px] shrink-0 ${
                                  optLabel.includes("Incorrect")
                                    ? "border-red-500/40 text-red-400"
                                    : "border-emerald-500/40 text-emerald-400"
                                }`}
                              >
                                {optLabel}
                              </Badge>
                            )}
                          </div>
                        )
                      })}
                    </div>

                    {/* Explanation */}
                    {q.explanation && (
                      <div className="ml-0 sm:ml-8 p-4 rounded-xl bg-primary/5 border border-primary/20">
                        <div className="flex items-center gap-2 mb-2">
                          <Lightbulb className="w-4 h-4 text-primary" />
                          <span className="text-xs font-bold text-primary uppercase tracking-wider">Solution Explanation</span>
                        </div>
                        <p className="text-sm text-foreground/80 leading-relaxed whitespace-pre-wrap">{q.explanation}</p>
                      </div>
                    )}

                    {/* Unanswered notice */}
                    {q.selectedOptionId === null && (
                      <div className="ml-0 sm:ml-8 p-3 rounded-lg bg-muted/30 border border-border/40 text-center">
                        <p className="text-xs text-muted-foreground font-medium">
                          <MinusCircle className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />
                          This question was not attempted.
                        </p>
                      </div>
                    )}
                  </CardContent>
                )}
              </Card>
            )
          })}
        </div>

        {/* Footer Action */}
        <div className="flex justify-center pt-4 pb-8">
          <Link href="/aptitude">
            <Button variant="outline" className="gap-2">
              <ArrowLeft className="w-4 h-4" />
              Back to All Assessments
            </Button>
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  )
}
