import type { AssessmentQuestion } from "@/modules/assessment/types";
import { contestsApi } from "@/modules/contests/api";
import { AlertCircle, Check, Circle, Loader2, Send } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Markdown } from "@/components/ui/markdown";
import { cn } from "@/lib/utils";

interface McqWorkspaceProps {
  questions: AssessmentQuestion[];
  attemptId: string;
  readOnly?: boolean;
  onFinished: () => Promise<void> | void;
}

export function McqWorkspace({
  questions: initialQuestions,
  attemptId,
  readOnly = false,
  onFinished,
}: McqWorkspaceProps) {
  const [questions, setQuestions] = useState(initialQuestions);
  const [activeIndex, setActiveIndex] = useState(0);
  const [saving, setSaving] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const answer = async (question: AssessmentQuestion, optionId: string) => {
    if (readOnly || saving) return;
    setError(null);
    setQuestions((current) =>
      current.map((item) =>
        item.questionId === question.questionId ? { ...item, selectedOptionId: optionId } : item,
      ),
    );
    setSaving(question.questionId);
    try {
      await contestsApi.answerSection(attemptId, {
        questionId: question.questionId,
        selectedOptionId: optionId,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save this answer");
    } finally {
      setSaving(null);
    }
  };

  const finish = async () => {
    if (readOnly || finishing) return;
    setFinishing(true);
    setError(null);
    try {
      await onFinished();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not finish this section");
    } finally {
      setFinishing(false);
    }
  };

  const question = questions[activeIndex];
  const answered = questions.filter((item) => item.selectedOptionId).length;

  if (!question) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
        This section has no questions.
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-background p-4 sm:p-6">
      <div className="mx-auto w-full max-w-4xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm text-muted-foreground">
              Question {activeIndex + 1} of {questions.length}
            </p>
            <p className="text-xs text-muted-foreground">
              {answered} answered · choose an option to save automatically
            </p>
          </div>
          <Button
            onClick={() => void finish()}
            disabled={readOnly || finishing || !!saving}
            className="bg-success text-success-foreground hover:bg-success/90"
          >
            {finishing ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Send className="mr-2 h-4 w-4" />
            )}
            {readOnly ? "Section submitted" : "Finish section"}
          </Button>
        </div>

        <div className="flex flex-wrap gap-2">
          {questions.map((item, index) => (
            <button
              key={item.questionId}
              type="button"
              onClick={() => setActiveIndex(index)}
              className={cn(
                "flex h-9 w-9 items-center justify-center rounded-md border text-xs font-semibold transition-colors",
                activeIndex === index
                  ? "border-primary bg-primary text-primary-foreground"
                  : item.selectedOptionId
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-border/60 bg-card text-muted-foreground hover:border-primary/50",
              )}
              aria-label={`Question ${index + 1}`}
            >
              {item.selectedOptionId ? <Check className="h-4 w-4" /> : index + 1}
            </button>
          ))}
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        <Card className="border-border/60 bg-card/40">
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <CardTitle className="text-base leading-6">{question.title}</CardTitle>
            <span className="shrink-0 text-xs text-muted-foreground">
              {question.marks} marks{question.negativeMarks ? ` · −${question.negativeMarks}` : ""}
            </span>
          </CardHeader>
          <CardContent className="space-y-5">
            <Markdown content={question.questionText} className="text-sm leading-6" />
            <div className="space-y-2">
              {question.options.map((option) => {
                const selected = question.selectedOptionId === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={readOnly || !!saving}
                    onClick={() => void answer(question, option.id)}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors",
                      selected
                        ? "border-primary bg-primary/10"
                        : "border-border/60 bg-background/60 hover:border-primary/50",
                      readOnly && "cursor-default",
                    )}
                  >
                    {selected ? (
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    ) : (
                      <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className="mr-1 font-mono text-xs text-muted-foreground">
                      {option.optionKey}
                    </span>
                    <span className="text-sm text-foreground">{option.optionText}</span>
                    {saving === question.questionId && selected && (
                      <Loader2 className="ml-auto mt-0.5 h-4 w-4 animate-spin text-muted-foreground" />
                    )}
                  </button>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
