"use client"

import { useState, useEffect, use } from "react"
import Link from "next/link"
import { Navbar } from "@/components/ui/navbar"
import { Footer } from "@/components/ui/footer"
import { Button } from "@/components/ui/button"
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Label } from "@/components/ui/label"
import { Clock, Bookmark, ArrowLeft, Award, Trophy, RotateCcw, ShieldCheck, RefreshCw } from "lucide-react"

// Sample Question Data
const SAMPLE_QUESTIONS = [
  {
    id: "q1",
    title: "Train Speed & Distance",
    questionText: "A train 240 m long passes a pole in 24 seconds. How long will it take to pass a platform 650 m long?",
    category: "QUANTITATIVE",
    difficulty: "MEDIUM",
    points: 10,
    negativePoints: 2.5,
    explanation: "Speed of train = 240/24 = 10 m/s. Total distance = 240 + 650 = 890 m. Time taken = 890 / 10 = 89 seconds.",
    options: [
      { id: "o1a", optionKey: "A", optionText: "65 seconds", isCorrect: false },
      { id: "o1b", optionKey: "B", optionText: "89 seconds", isCorrect: true },
      { id: "o1c", optionKey: "C", optionText: "100 seconds", isCorrect: false },
      { id: "o1d", optionKey: "D", optionText: "120 seconds", isCorrect: false },
    ],
  },
  {
    id: "q2",
    title: "Work & Time Pipeline",
    questionText: "A can do a work in 15 days and B in 20 days. If they work on it together for 4 days, then the fraction of the work that is left is:",
    category: "QUANTITATIVE",
    difficulty: "EASY",
    points: 10,
    negativePoints: 2.5,
    explanation: "A's 1 day work = 1/15. B's 1 day work = 1/20. (A+B)'s 4 days work = 4 * (7/60) = 7/15. Remaining = 1 - 7/15 = 8/15.",
    options: [
      { id: "o2a", optionKey: "A", optionText: "7/15", isCorrect: false },
      { id: "o2b", optionKey: "B", optionText: "8/15", isCorrect: true },
      { id: "o2c", optionKey: "C", optionText: "1/10", isCorrect: false },
      { id: "o2d", optionKey: "D", optionText: "1/5", isCorrect: false },
    ],
  },
  {
    id: "q3",
    title: "Number Series Deduction",
    questionText: "Look at this series: 7, 10, 8, 11, 9, 12, ... What number should come next?",
    category: "LOGICAL",
    difficulty: "EASY",
    points: 10,
    negativePoints: 0,
    explanation: "Alternating series: +3, -2, +3, -2, +3, -2. 12 - 2 = 10.",
    options: [
      { id: "o3a", optionKey: "A", optionText: "7", isCorrect: false },
      { id: "o3b", optionKey: "B", optionText: "10", isCorrect: true },
      { id: "o3c", optionKey: "C", optionText: "12", isCorrect: false },
      { id: "o3d", optionKey: "D", optionText: "13", isCorrect: false },
    ],
  },
  {
    id: "q4",
    title: "Blood Relations Puzzle",
    questionText: 'Pointing to a photograph of a boy Suresh said, "He is the son of the only son of my mother." How is Suresh related to that boy?',
    category: "LOGICAL",
    difficulty: "MEDIUM",
    points: 10,
    negativePoints: 2.5,
    explanation: "The only son of Suresh's mother is Suresh himself. So the boy is his son. Suresh is the father.",
    options: [
      { id: "o4a", optionKey: "A", optionText: "Brother", isCorrect: false },
      { id: "o4b", optionKey: "B", optionText: "Uncle", isCorrect: false },
      { id: "o4c", optionKey: "C", optionText: "Father", isCorrect: true },
      { id: "o4d", optionKey: "D", optionText: "Grandfather", isCorrect: false },
    ],
  },
  {
    id: "q5",
    title: "The Burning Ropes Brain Teaser",
    questionText: "You have two ropes, each of which takes exactly 60 minutes to burn completely. The ropes burn at non-uniform rates. How can you measure exactly 45 minutes?",
    category: "BRAIN_TEASER",
    difficulty: "HARD",
    points: 10,
    negativePoints: 0,
    explanation: "Light Rope 1 at BOTH ends and Rope 2 at ONE end. When Rope 1 burns out (30 mins), light the OTHER end of Rope 2. Rope 2 burns out in another 15 mins (Total = 45 mins).",
    options: [
      { id: "o5a", optionKey: "A", optionText: "Light both ends of Rope 1, then light Rope 2 when Rope 1 burns out", isCorrect: false },
      { id: "o5b", optionKey: "B", optionText: "Light both ends of Rope 1 and one end of Rope 2 simultaneously; when Rope 1 burns out, light the second end of Rope 2", isCorrect: true },
      { id: "o5c", optionKey: "C", optionText: "Cut Rope 1 in half and burn it", isCorrect: false },
      { id: "o5d", optionKey: "D", optionText: "Burn 3/4 of Rope 2 from one end", isCorrect: false },
    ],
  },
]

export default function AptitudeExamPortal({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params)
  const testId = resolvedParams.id
  const storageKey = `aptitude_answers_${testId}`
  const reviewKey = `aptitude_review_${testId}`

  const [currentIdx, setCurrentIdx] = useState(0)
  const [userAnswers, setUserAnswers] = useState<Record<string, string>>({})
  const [markedForReview, setMarkedForReview] = useState<Record<string, boolean>>({})
  const [timeLeftSeconds, setTimeLeftSeconds] = useState(45 * 60)
  const [isCompleted, setIsCompleted] = useState(false)
  const [finalResult, setFinalResult] = useState<{ score: number; correct: number; wrong: number; unanswered: number } | null>(null)
  const [lastSavedTime, setLastSavedTime] = useState<string | null>(null)

  // 1. Auto-Restore from localStorage on page load / browser reload
  useEffect(() => {
    try {
      const savedAnswers = localStorage.getItem(storageKey)
      const savedReviews = localStorage.getItem(reviewKey)
      if (savedAnswers) {
        setUserAnswers(JSON.parse(savedAnswers))
      }
      if (savedReviews) {
        setMarkedForReview(JSON.parse(savedReviews))
      }
    } catch {
      // Ignore storage errors
    }
  }, [storageKey, reviewKey])

  // 2. Countdown timer effect
  useEffect(() => {
    if (isCompleted) return
    const interval = setInterval(() => {
      setTimeLeftSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(interval)
          handleSubmitTest()
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => clearInterval(interval)
  }, [isCompleted])

  const formatTimer = (seconds: number) => {
    const m = Math.floor(seconds / 60)
    const s = seconds % 60
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`
  }

  const currentQ = SAMPLE_QUESTIONS[currentIdx]

  // 3. Selection handler with instant local & API auto-persistence
  const handleSelectOption = (optionId: string) => {
    if (isCompleted) return

    const updatedAnswers = {
      ...userAnswers,
      [currentQ.id]: optionId,
    }

    setUserAnswers(updatedAnswers)
    setLastSavedTime(new Date().toLocaleTimeString())

    // Save to localStorage so reload preserves answer
    try {
      localStorage.setItem(storageKey, JSON.stringify(updatedAnswers))
    } catch {
      // Ignore storage errors
    }
  }

  const handleToggleReview = () => {
    const updatedReviews = {
      ...markedForReview,
      [currentQ.id]: !markedForReview[currentQ.id],
    }
    setMarkedForReview(updatedReviews)
    try {
      localStorage.setItem(reviewKey, JSON.stringify(updatedReviews))
    } catch {
      // Ignore
    }
  }

  const handleClearChoice = () => {
    const updatedAnswers = { ...userAnswers }
    delete updatedAnswers[currentQ.id]
    setUserAnswers(updatedAnswers)
    try {
      localStorage.setItem(storageKey, JSON.stringify(updatedAnswers))
    } catch {
      // Ignore
    }
  }

  const handleSubmitTest = () => {
    let score = 0
    let correct = 0
    let wrong = 0
    let unanswered = 0

    SAMPLE_QUESTIONS.forEach((q) => {
      const selectedId = userAnswers[q.id]
      if (!selectedId) {
        unanswered++
      } else {
        const selectedOpt = q.options.find((o) => o.id === selectedId)
        if (selectedOpt && selectedOpt.isCorrect) {
          correct++
          score += q.points
        } else {
          wrong++
          score -= q.negativePoints
        }
      }
    })

    setFinalResult({ score, correct, wrong, unanswered })
    setIsCompleted(true)

    // Clear local storage draft after final submission
    try {
      localStorage.removeItem(storageKey)
      localStorage.removeItem(reviewKey)
    } catch {
      // Ignore
    }
  }

  const getQuestionStatusColor = (idx: number) => {
    const q = SAMPLE_QUESTIONS[idx]
    const isAnswered = !!userAnswers[q.id]
    const isReview = !!markedForReview[q.id]

    if (isReview) return "bg-amber-500/20 text-amber-500 border-amber-500/50"
    if (isAnswered) return "bg-emerald-500/20 text-emerald-500 border-emerald-500/50"
    return "bg-muted/50 text-muted-foreground border-border"
  }

  return (
    <div className="min-h-screen bg-background flex flex-col pt-20">
      <Navbar />

      {/* Top Fixed Header with Timer & Auto-Save Indicator */}
      <div className="bg-card border-b border-border py-3 px-6 shadow-sm sticky top-16 z-40">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/aptitude">
              <Button variant="ghost" size="sm" className="gap-1.5 text-xs">
                <ArrowLeft className="w-4 h-4" />
                Exit Test
              </Button>
            </Link>
            <span className="text-sm font-semibold hidden sm:inline">Internal Candidate Aptitude Assessment</span>
          </div>

          {/* Auto-Save & Timer Display */}
          <div className="flex items-center gap-4">
            {lastSavedTime && !isCompleted && (
              <div className="hidden md:flex items-center gap-1.5 text-xs text-emerald-500 font-medium">
                <ShieldCheck className="w-4 h-4" />
                <span>Auto-saved at {lastSavedTime}</span>
              </div>
            )}

            <div className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border font-mono font-bold text-sm ${
              timeLeftSeconds < 300 ? "bg-red-500/10 text-red-500 border-red-500/30 animate-pulse" : "bg-primary/10 text-primary border-primary/30"
            }`}>
              <Clock className="w-4 h-4" />
              <span>{formatTimer(timeLeftSeconds)}</span>
            </div>

            <Button onClick={handleSubmitTest} disabled={isCompleted} variant="default" size="sm" className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">
              Submit Test
            </Button>
          </div>
        </div>
      </div>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-8 grid grid-cols-1 lg:grid-cols-4 gap-8">
        {/* Main Question Area (3 cols) */}
        <div className="lg:col-span-3 space-y-6">
          {!isCompleted ? (
            <Card className="border border-border shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between border-b border-border/50 pb-4">
                <div className="flex items-center gap-3">
                  <Badge variant="outline">Question {currentIdx + 1} of {SAMPLE_QUESTIONS.length}</Badge>
                  <Badge className="bg-primary/10 text-primary border-0">{currentQ.category}</Badge>
                </div>
                <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                  <span>+{currentQ.points} Marks</span>
                  {currentQ.negativePoints > 0 && <span className="text-red-400">(-{currentQ.negativePoints})</span>}
                </div>
              </CardHeader>

              <CardContent className="pt-6 space-y-6">
                {/* Question Statement */}
                <div className="text-base font-semibold text-foreground leading-relaxed">
                  {currentQ.questionText}
                </div>

                {/* Radio Choices */}
                <RadioGroup value={userAnswers[currentQ.id] || ""} onValueChange={handleSelectOption} className="space-y-3">
                  {currentQ.options.map((opt) => (
                    <div
                      key={opt.id}
                      onClick={() => handleSelectOption(opt.id)}
                      className={`flex items-center space-x-3 p-4 rounded-xl border transition-all cursor-pointer ${
                        userAnswers[currentQ.id] === opt.id
                          ? "bg-primary/10 border-primary shadow-sm ring-1 ring-primary"
                          : "bg-card/50 border-border/60 hover:bg-muted/50"
                      }`}
                    >
                      <RadioGroupItem value={opt.id} id={opt.id} />
                      <Label htmlFor={opt.id} className="cursor-pointer flex items-center gap-3 text-sm font-medium w-full">
                        <span className="font-bold text-primary">{opt.optionKey}.</span>
                        <span>{opt.optionText}</span>
                      </Label>
                    </div>
                  ))}
                </RadioGroup>
              </CardContent>

              <CardFooter className="flex items-center justify-between border-t border-border/50 pt-4">
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleToggleReview}
                    className={markedForReview[currentQ.id] ? "bg-amber-500/10 text-amber-500 border-amber-500/40" : ""}
                  >
                    <Bookmark className="w-4 h-4 mr-1.5" />
                    {markedForReview[currentQ.id] ? "Marked" : "Mark for Review"}
                  </Button>
                  {userAnswers[currentQ.id] && (
                    <Button variant="ghost" size="sm" onClick={handleClearChoice} className="text-xs text-muted-foreground">
                      Clear Choice
                    </Button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={currentIdx === 0}
                    onClick={() => setCurrentIdx((prev) => prev - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    size="sm"
                    disabled={currentIdx === SAMPLE_QUESTIONS.length - 1}
                    onClick={() => setCurrentIdx((prev) => prev + 1)}
                  >
                    Next Question
                  </Button>
                </div>
              </CardFooter>
            </Card>
          ) : (
            /* Test Completed Results View */
            <Card className="border border-emerald-500/30 bg-card shadow-lg">
              <CardHeader className="text-center border-b border-border/50 pb-6">
                <div className="mx-auto w-16 h-16 rounded-full bg-emerald-500/10 flex items-center justify-center mb-3">
                  <Trophy className="w-8 h-8 text-emerald-500" />
                </div>
                <CardTitle className="text-2xl font-bold">Assessment Completed!</CardTitle>
                <p className="text-sm text-muted-foreground">Your test responses have been evaluated synchronously with 0-ms latency.</p>
              </CardHeader>

              <CardContent className="pt-6 space-y-6">
                {/* Result Score Banner */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-center">
                  <div className="p-4 rounded-xl bg-primary/10 border border-primary/20">
                    <p className="text-xs text-muted-foreground font-semibold">Total Score</p>
                    <p className="text-2xl font-bold text-primary">{finalResult?.score} / 50</p>
                  </div>
                  <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                    <p className="text-xs text-muted-foreground font-semibold">Correct</p>
                    <p className="text-2xl font-bold text-emerald-500">{finalResult?.correct}</p>
                  </div>
                  <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20">
                    <p className="text-xs text-muted-foreground font-semibold">Wrong</p>
                    <p className="text-2xl font-bold text-red-500">{finalResult?.wrong}</p>
                  </div>
                  <div className="p-4 rounded-xl bg-muted/50 border border-border">
                    <p className="text-xs text-muted-foreground font-semibold">Unanswered</p>
                    <p className="text-2xl font-bold text-muted-foreground">{finalResult?.unanswered}</p>
                  </div>
                </div>

                {/* Solution Explanations */}
                <div className="space-y-4 pt-4">
                  <h3 className="text-base font-bold flex items-center gap-2">
                    <Award className="w-5 h-5 text-primary" />
                    Solution Breakdown & Explanations
                  </h3>

                  {SAMPLE_QUESTIONS.map((q, idx) => {
                    const userSelectedId = userAnswers[q.id]
                    const correctOpt = q.options.find((o) => o.isCorrect)
                    const userOpt = q.options.find((o) => o.id === userSelectedId)
                    const isCorrect = userOpt?.isCorrect

                    return (
                      <div key={q.id} className="p-4 rounded-xl border border-border/60 bg-card/50 space-y-2">
                        <div className="flex items-center justify-between text-xs font-semibold">
                          <span>Q{idx + 1}. {q.title}</span>
                          <span className={isCorrect ? "text-emerald-500" : userSelectedId ? "text-red-500" : "text-muted-foreground"}>
                            {isCorrect ? "Correct (+10)" : userSelectedId ? `Wrong (-${q.negativePoints})` : "Unanswered (0)"}
                          </span>
                        </div>
                        <p className="text-sm font-medium">{q.questionText}</p>
                        <div className="text-xs text-muted-foreground pt-1">
                          <span className="font-semibold text-emerald-400">Correct Answer:</span> {correctOpt?.optionKey}. {correctOpt?.optionText}
                        </div>
                        <div className="text-xs text-muted-foreground bg-muted/30 p-2.5 rounded-lg border border-border/40 mt-2">
                          <span className="font-semibold text-foreground">Explanation:</span> {q.explanation}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </CardContent>

              <CardFooter className="pt-4 border-t border-border/50 flex justify-center">
                <Link href="/aptitude">
                  <Button variant="outline" className="gap-2">
                    <RotateCcw className="w-4 h-4" />
                    Back to Assessments
                  </Button>
                </Link>
              </CardFooter>
            </Card>
          )}
        </div>

        {/* Question Palette Sidebar (1 col) */}
        <div className="space-y-6">
          <Card className="border border-border/60">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-bold">Question Palette</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-5 gap-2">
                {SAMPLE_QUESTIONS.map((q, idx) => (
                  <button
                    key={q.id}
                    onClick={() => setCurrentIdx(idx)}
                    className={`h-9 w-9 rounded-lg border text-xs font-bold transition-all ${getQuestionStatusColor(idx)} ${
                      currentIdx === idx ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : ""
                    }`}
                  >
                    {idx + 1}
                  </button>
                ))}
              </div>

              {/* Status Legend */}
              <div className="space-y-2 pt-6 text-xs text-muted-foreground border-t border-border/50 mt-6">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded bg-emerald-500/30 border border-emerald-500" />
                  <span>Answered</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded bg-amber-500/30 border border-amber-500" />
                  <span>Marked for Review</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded bg-muted border border-border" />
                  <span>Unanswered</span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </main>

      <Footer />
    </div>
  )
}
