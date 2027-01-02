import { aptitudeApi } from "@/modules/aptitude/api";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Footer } from "@/components/ui/footer";
import { KatexRenderer } from "@/components/ui/katex-renderer";
import { useAptitudeStore } from "@/modules/aptitude/useAptitudeStore";
import { ProtectedImage } from "@/modules/media/ProtectedImage";
import {
  ArrowLeft,
  Award,
  Bookmark,
  Brain,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  ImageIcon,
  Loader2,
  RotateCcw,
  Sigma,
} from "lucide-react";

interface SampleQuestionType {
  id: string;
  title: string;
  questionText: string;
  latexEquation?: string;
  imageMediaId?: string;
  imageUrl?: string;
  imageCaption?: string;
  category: string;
  difficulty: string;
  points: number;
  negativePoints: number;
  options: {
    id: string;
    optionKey: string;
    optionText: string;
    imageMediaId?: string;
    imageUrl?: string;
  }[];
  _correctOptionId?: string;
  _explanation?: string;
}

// Fallback Candidate Question Schema (used if offline/demo)
const SAMPLE_QUESTIONS: SampleQuestionType[] = [
  {
    id: "767abf58-242f-4aaa-b752-215148713629",
    title: "Spatial Matrix & Diagram Pattern",
    questionText:
      "Which figure from the options completes the missing tile marked with '?' in the pattern grid?",
    imageMediaId: "806ede85-9c43-4286-b691-d9776fba8539",
    imageCaption: "Visual Spatial Reasoning Grid (3x3 Matrix)",
    category: "LOGICAL",
    difficulty: "MEDIUM",
    points: 10,
    negativePoints: 2.5,
    options: [
      {
        id: "oi1a",
        optionKey: "A",
        optionText: "Inverted Triangle with Circle",
        imageMediaId: "806ede85-9c43-4286-b691-d9776fba8539",
      },
      {
        id: "oi1b",
        optionKey: "B",
        optionText: "Shaded Pentagon with Dual Lines",
        imageMediaId: "806ede85-9c43-4286-b691-d9776fba8539",
      },
      {
        id: "oi1c",
        optionKey: "C",
        optionText: "Crossed Diamond",
        imageMediaId: "806ede85-9c43-4286-b691-d9776fba8539",
      },
      {
        id: "oi1d",
        optionKey: "D",
        optionText: "Dotted Oval",
        imageMediaId: "806ede85-9c43-4286-b691-d9776fba8539",
      },
    ],
    _correctOptionId: "oi1b",
    _explanation:
      "Each row rotates the inner polygon 90° clockwise while alternating the shading fill. Option B matches the required rotation.",
  },
  {
    id: "q1",
    title: "Train Speed & Distance",
    questionText:
      "A train 240 m long passes a pole in 24 seconds. How long will it take to pass a platform 650 m long?",
    category: "QUANTITATIVE",
    difficulty: "MEDIUM",
    points: 10,
    negativePoints: 2.5,
    options: [
      { id: "o1a", optionKey: "A", optionText: "65 seconds" },
      { id: "o1b", optionKey: "B", optionText: "89 seconds" },
      { id: "o1c", optionKey: "C", optionText: "100 seconds" },
      { id: "o1d", optionKey: "D", optionText: "120 seconds" },
    ],
    _correctOptionId: "o1b",
    _explanation:
      "Speed of train = 240/24 = 10 m/s. Total distance = 240 + 650 = 890 m. Time taken = 890 / 10 = 89 seconds.",
  },
  {
    id: "q4",
    title: "Blood Relations Puzzle",
    questionText:
      'Pointing to a photograph of a boy Suresh said, "He is the son of the only son of my mother." How is Suresh related to that boy?',
    category: "LOGICAL",
    difficulty: "MEDIUM",
    points: 10,
    negativePoints: 2.5,
    options: [
      { id: "o4a", optionKey: "A", optionText: "Brother" },
      { id: "o4b", optionKey: "B", optionText: "Uncle" },
      { id: "o4c", optionKey: "C", optionText: "Father" },
      { id: "o4d", optionKey: "D", optionText: "Grandfather" },
    ],
    _correctOptionId: "o4c",
    _explanation:
      "The only son of Suresh's mother is Suresh himself. So the boy is his son. Suresh is the father.",
  },
];

export function AptitudeExamPage() {
  const testId = useParams().id as string;

  const [mounted, setMounted] = useState(false);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [testMeta, setTestMeta] = useState<any>(null);
  const [loadedQuestions, setLoadedQuestions] = useState<any[] | null>(null);
  const [isLoadingTest, setIsLoadingTest] = useState(true);
  const [isCompleted, setIsCompleted] = useState(false);

  // Zustand Store selectors & actions
  const selectOption = useAptitudeStore((s) => s.selectOption);
  const clearChoice = useAptitudeStore((s) => s.clearChoice);
  const toggleReview = useAptitudeStore((s) => s.toggleReview);
  const getAnswer = useAptitudeStore((s) => s.getAnswer);
  const isReviewed = useAptitudeStore((s) => s.isReviewed);
  const saveResult = useAptitudeStore((s) => s.saveResult);
  const clearTestState = useAptitudeStore((s) => s.clearTestState);
  const savedResult = useAptitudeStore((s) => s.results[testId]);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Fetch Test & Questions dynamically from backend API
  useEffect(() => {
    if (!mounted || !testId) return;
    setIsLoadingTest(true);
    aptitudeApi
      .test(testId)
      .then((test) => {
        setTestMeta(test);
        if (test.questions?.length) setLoadedQuestions(test.questions);
      })
      .catch((err) => console.error("Error fetching test details:", err))
      .finally(() => setIsLoadingTest(false));
  }, [testId, mounted]);

  const activeQuestions =
    loadedQuestions && loadedQuestions.length > 0 ? loadedQuestions : SAMPLE_QUESTIONS;
  const TOTAL_DURATION_SECONDS = (testMeta?.durationMinutes || 30) * 60;
  const [timeLeftSeconds, setTimeLeftSeconds] = useState(TOTAL_DURATION_SECONDS);

  // Wall-Clock Epoch Start Timestamp for 100% Precision Timing
  const [startTimeMs, setStartTimeMs] = useState<number | null>(null);

  useEffect(() => {
    if (!mounted) return;
    const key = `aptitude_start_ms_${testId}`;
    const start = localStorage.getItem(key);
    if (!start) {
      const now = Date.now();
      localStorage.setItem(key, now.toString());
      setStartTimeMs(now);
    } else {
      setStartTimeMs(parseInt(start, 10));
    }
  }, [testId, mounted]);

  useEffect(() => {
    if (savedResult) {
      setIsCompleted(true);
    } else {
      setIsCompleted(false);
    }
  }, [savedResult]);

  // Wall-Clock Accuracy Timer
  useEffect(() => {
    if (!mounted || isCompleted || !startTimeMs) return;

    const tick = () => {
      const elapsedSeconds = Math.floor((Date.now() - startTimeMs) / 1000);
      const remaining = TOTAL_DURATION_SECONDS - elapsedSeconds;

      if (remaining <= 0) {
        setTimeLeftSeconds(0);
        handleSubmitTest();
      } else {
        setTimeLeftSeconds(remaining);
      }
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [isCompleted, startTimeMs, mounted, TOTAL_DURATION_SECONDS]);

  const formatTimer = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  const currentQ = activeQuestions[currentIdx] || activeQuestions[0];
  const currentAnswer = useAptitudeStore((s) => s.answers[`${testId}:${currentQ.id}`]) || "";
  const currentIsReviewed = useAptitudeStore((s) =>
    Boolean(s.markedForReview[`${testId}:${currentQ.id}`]),
  );

  const handleSelectOption = (optionId: string) => {
    if (isCompleted) return;
    selectOption(testId, currentQ.id, optionId);
  };

  const handleToggleReview = () => {
    toggleReview(testId, currentQ.id);
  };

  const handleClearChoice = () => {
    clearChoice(testId, currentQ.id);
  };

  const handleSubmitTest = () => {
    let score = 0;
    let correct = 0;
    let wrong = 0;
    let unanswered = 0;

    activeQuestions.forEach((q) => {
      const selectedId = getAnswer(testId, q.id);
      if (!selectedId) {
        unanswered++;
      } else if (
        selectedId === q._correctOptionId ||
        selectedId === q.options?.find((o: any) => o.isCorrect)?.id
      ) {
        correct++;
        score += q.points || 10;
      } else {
        wrong++;
        score -= q.negativePoints || 0;
      }
    });

    const finalRes = {
      score: Math.max(0, score),
      correct,
      wrong,
      unanswered,
      completedAt: new Date().toISOString(),
    };

    saveResult(testId, finalRes);
    setIsCompleted(true);
  };

  const handleRetakeTest = () => {
    localStorage.removeItem(`aptitude_start_ms_${testId}`);
    clearTestState(testId);
    setIsCompleted(false);
    setCurrentIdx(0);
    setStartTimeMs(Date.now());
    setTimeLeftSeconds(TOTAL_DURATION_SECONDS);
  };

  const getQuestionStatusColor = (idx: number) => {
    if (!mounted) return "bg-card/60 text-muted-foreground border-border/80";
    const q = activeQuestions[idx];
    if (!q) return "bg-card/60 text-muted-foreground border-border/80";
    const isAnswered = !!getAnswer(testId, q.id);
    const isRev = isReviewed(testId, q.id);

    if (isRev) return "bg-amber-500/20 text-amber-500 border-amber-500/50 shadow-sm";
    if (isAnswered) return "bg-emerald-500/20 text-emerald-400 border-emerald-500/50 shadow-sm";
    return "bg-card/60 text-muted-foreground border-border/80 hover:bg-muted/50";
  };

  if (!mounted || isLoadingTest) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary mb-3" />
        <span className="text-sm font-semibold text-muted-foreground">
          Loading assessment questions...
        </span>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Distraction-Free Unified Exam Header (Sticky top-0 z-50) */}
      <header className="sticky top-0 z-50 w-full border-b border-border/80 bg-card/95 backdrop-blur-xl px-6 py-3.5 shadow-md">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          {/* Brand Logo & Back to Assessments */}
          <div className="flex items-center gap-4">
            <Link to="/aptitude">
              <Button
                variant="ghost"
                size="sm"
                className="gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="w-4 h-4" />
                Exit Assessment
              </Button>
            </Link>
            <div className="h-4 w-px bg-border hidden sm:block" />
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-primary/20 flex items-center justify-center text-primary">
                <Brain className="w-4 h-4" />
              </div>
              <span className="text-sm font-bold tracking-tight text-foreground hidden sm:inline">
                {testMeta?.title || "Candidate Aptitude Assessment"}
              </span>
            </div>
          </div>

          {/* Wall-Clock Precision Timer & Submit Test Button */}
          <div className="flex items-center gap-3">
            <div
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full border font-mono font-bold text-sm shadow-inner transition-all ${
                timeLeftSeconds < 300
                  ? "bg-red-500/10 text-red-500 border-red-500/30 animate-pulse"
                  : "bg-primary/10 text-primary border-primary/30"
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>{formatTimer(timeLeftSeconds)}</span>
            </div>

            <Button
              onClick={handleSubmitTest}
              disabled={isCompleted}
              size="sm"
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold shadow-md shadow-emerald-600/20"
            >
              Submit Test
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-8 grid grid-cols-1 lg:grid-cols-4 gap-8">
        {/* Main Question Area (3 cols) */}
        <div className="lg:col-span-3 space-y-6">
          {!isCompleted ? (
            <Card className="border border-border/70 shadow-md bg-card/70 backdrop-blur-xl">
              <CardHeader className="flex flex-row items-center justify-between border-b border-border/50 pb-4">
                <div className="flex items-center gap-2.5">
                  <Badge
                    variant="outline"
                    className="font-mono text-xs px-2.5 py-0.5 border-border/80 bg-muted/30"
                  >
                    Question {currentIdx + 1} of {activeQuestions.length}
                  </Badge>
                  <Badge className="bg-primary/15 text-primary border-0 font-semibold text-xs">
                    {currentQ.category}
                  </Badge>
                  {currentQ.latexEquation && (
                    <Badge
                      variant="secondary"
                      className="gap-1 text-xs bg-indigo-500/10 text-indigo-400 border border-indigo-500/20"
                    >
                      <Sigma className="w-3.5 h-3.5" />
                      LaTeX Math
                    </Badge>
                  )}
                  {((currentQ as any).imageMediaId || currentQ.imageUrl) && (
                    <Badge
                      variant="secondary"
                      className="gap-1 text-xs bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      Diagram Question
                    </Badge>
                  )}
                </div>
                <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                  <span className="text-emerald-400">+{currentQ.points || 10} Marks</span>
                  {(currentQ.negativePoints || 0) > 0 && (
                    <span className="text-red-400">(-{currentQ.negativePoints})</span>
                  )}
                </div>
              </CardHeader>

              <CardContent className="pt-6 space-y-6">
                {/* Question Statement */}
                <div className="text-lg font-semibold text-foreground leading-relaxed">
                  {currentQ.questionText}
                </div>

                {/* KaTeX Rendered LaTeX Math Equation Block */}
                {currentQ.latexEquation && (
                  <div className="my-6 p-6 rounded-2xl bg-gradient-to-br from-primary/10 via-card to-secondary/10 border border-primary/30 shadow-lg flex flex-col items-center justify-center">
                    <div className="text-2xl py-3 text-primary tracking-wide">
                      <KatexRenderer equation={currentQ.latexEquation} displayMode={true} />
                    </div>
                  </div>
                )}

                {/* Image / Diagram Illustration Block */}
                {((currentQ as any).imageMediaId || currentQ.imageUrl) && (
                  <div className="my-6 rounded-2xl border border-border/60 overflow-hidden bg-card/60 p-4 flex flex-col items-center shadow-inner">
                    <ProtectedImage
                      mediaId={(currentQ as any).imageMediaId}
                      fallbackUrl={currentQ.imageUrl}
                      alt={currentQ.imageCaption || "Question Diagram"}
                      className="max-h-72 rounded-xl object-cover shadow-md mb-2 border border-border/40"
                    />
                    {currentQ.imageCaption && (
                      <span className="text-xs text-muted-foreground italic font-medium">
                        {currentQ.imageCaption}
                      </span>
                    )}
                  </div>
                )}

                {/* Styled Radio Choice Cards */}
                <div className="space-y-3.5">
                  {currentQ.options?.map((opt: any) => {
                    const optionId = opt.id || opt.optionKey;
                    const isSelected = currentAnswer === optionId;
                    return (
                      <div
                        key={optionId}
                        onClick={() => handleSelectOption(optionId)}
                        className={`flex items-center space-x-3.5 p-4 rounded-xl border transition-colors duration-75 cursor-pointer ${
                          isSelected
                            ? "bg-primary/15 border-primary shadow-md shadow-primary/10 ring-1 ring-primary"
                            : "bg-card/50 border-border/70 hover:bg-muted/40 hover:border-border"
                        }`}
                      >
                        <div
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold transition-colors ${
                            isSelected
                              ? "bg-primary text-primary-foreground"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {opt.optionKey}
                        </div>
                        <div className="flex-1 flex flex-col sm:flex-row sm:items-center gap-3">
                          <span className="text-foreground text-sm font-semibold">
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
                        {isSelected && (
                          <div className="w-2.5 h-2.5 rounded-full bg-primary shrink-0" />
                        )}
                      </div>
                    );
                  })}
                </div>
              </CardContent>

              <CardFooter className="flex items-center justify-between border-t border-border/50 pt-4">
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleToggleReview}
                    className={`gap-1.5 text-xs font-semibold ${
                      currentIsReviewed
                        ? "bg-amber-500/20 text-amber-500 border-amber-500/40 hover:bg-amber-500/30"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Bookmark className="w-3.5 h-3.5" />
                    {currentIsReviewed ? "Marked for Review" : "Mark for Review"}
                  </Button>

                  {currentAnswer && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleClearChoice}
                      className="text-xs text-muted-foreground hover:text-foreground"
                    >
                      Clear Selection
                    </Button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={currentIdx === 0}
                    onClick={() => setCurrentIdx((prev) => prev - 1)}
                    className="gap-1 text-xs"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    Previous
                  </Button>

                  <Button
                    variant="default"
                    size="sm"
                    disabled={currentIdx === activeQuestions.length - 1}
                    onClick={() => setCurrentIdx((prev) => prev + 1)}
                    className="gap-1 text-xs"
                  >
                    Next
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              </CardFooter>
            </Card>
          ) : (
            <Card className="border border-border/70 shadow-md bg-card/70 backdrop-blur-xl">
              <CardHeader className="text-center border-b border-border/50 pb-6">
                <div className="w-12 h-12 rounded-full bg-emerald-500/20 text-emerald-500 mx-auto flex items-center justify-center mb-3">
                  <CheckCircle className="w-6 h-6" />
                </div>
                <CardTitle className="text-2xl font-bold">
                  Assessment Submitted Successfully!
                </CardTitle>
                <CardDescription className="text-sm">
                  Your response has been calculated with synchronous server precision.
                </CardDescription>
              </CardHeader>

              <CardContent className="pt-6 space-y-6">
                {/* Result Score Banner */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-center">
                  <div className="p-4 rounded-xl bg-primary/10 border border-primary/20">
                    <p className="text-xs text-muted-foreground font-semibold">Total Score</p>
                    <p className="text-2xl font-bold text-primary">
                      {savedResult?.score ?? 0} Marks
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                    <p className="text-xs text-muted-foreground font-semibold">Correct</p>
                    <p className="text-2xl font-bold text-emerald-500">
                      {savedResult?.correct ?? 0}
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20">
                    <p className="text-xs text-muted-foreground font-semibold">Wrong</p>
                    <p className="text-2xl font-bold text-red-500">{savedResult?.wrong ?? 0}</p>
                  </div>
                  <div className="p-4 rounded-xl bg-muted/50 border border-border">
                    <p className="text-xs text-muted-foreground font-semibold">Unanswered</p>
                    <p className="text-2xl font-bold text-muted-foreground">
                      {savedResult?.unanswered ?? 0}
                    </p>
                  </div>
                </div>

                {/* Solution Explanations */}
                <div className="space-y-4 pt-4">
                  <h3 className="text-base font-bold flex items-center gap-2">
                    <Award className="w-5 h-5 text-primary" />
                    Solution Breakdown & Explanations
                  </h3>

                  {activeQuestions.map((q, idx) => {
                    const userSelectedId = getAnswer(testId, q.id);
                    const correctOpt = q.options?.find(
                      (o: any) => o.isCorrect || o.id === q._correctOptionId,
                    );
                    const userOpt = q.options?.find((o: any) => o.id === userSelectedId);
                    const isCorrect =
                      userSelectedId === correctOpt?.id || userSelectedId === q._correctOptionId;

                    return (
                      <div
                        key={q.id}
                        className="p-4 rounded-xl border border-border/60 bg-card/50 space-y-2"
                      >
                        <div className="flex items-center justify-between text-xs font-semibold">
                          <span>
                            Q{idx + 1}. {q.title}
                          </span>
                          <span
                            className={
                              isCorrect
                                ? "text-emerald-500"
                                : userSelectedId
                                  ? "text-red-500"
                                  : "text-muted-foreground"
                            }
                          >
                            {isCorrect
                              ? "Correct"
                              : userSelectedId
                                ? `Wrong (-${q.negativePoints || 0})`
                                : "Unanswered (0)"}
                          </span>
                        </div>
                        <p className="text-sm font-medium">{q.questionText}</p>
                        {q.latexEquation && (
                          <div className="py-2">
                            <KatexRenderer equation={q.latexEquation} displayMode={false} />
                          </div>
                        )}
                        <div className="text-xs text-muted-foreground pt-1">
                          <span className="font-semibold text-emerald-400">Correct Answer:</span>{" "}
                          {correctOpt?.optionKey}. {correctOpt?.optionText}
                        </div>
                        {(q.explanation || q._explanation) && (
                          <div className="text-xs text-muted-foreground bg-muted/30 p-2.5 rounded-lg border border-border/40 mt-2">
                            <span className="font-semibold text-foreground">Explanation:</span>{" "}
                            {q.explanation || q._explanation}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </CardContent>

              <CardFooter className="pt-4 border-t border-border/50 flex justify-center gap-3">
                <Button variant="outline" onClick={handleRetakeTest} className="gap-2">
                  <RotateCcw className="w-4 h-4" />
                  Retake Test
                </Button>
                <Link to="/aptitude">
                  <Button variant="default" className="gap-2">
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
                {activeQuestions.map((q, idx) => (
                  <button
                    key={q.id}
                    onClick={() => setCurrentIdx(idx)}
                    className={`h-9 w-9 rounded-lg border text-xs font-bold transition-all ${getQuestionStatusColor(idx)} ${
                      currentIdx === idx
                        ? "ring-2 ring-primary ring-offset-2 ring-offset-background"
                        : ""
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
                  <div className="w-3 h-3 rounded bg-card/60 border border-border/80" />
                  <span>Unanswered</span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </main>

      <Footer />
    </div>
  );
}
