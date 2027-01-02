import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { AiSubtype, ProblemType } from "@/modules/problems/types";
import { BrainCircuit, Code2, Info, LockKeyhole } from "lucide-react";

export interface ProblemAssessmentValues {
  type: ProblemType;
  aiSubtype: AiSubtype | null;
  aiEnabled: boolean;
  aiTokenBudget: number | null;
  aiSystemPrompt: string;
  aiAllowedFullCode: boolean;
  starterCode: string | Record<string, string>;
}

interface Props {
  value: ProblemAssessmentValues;
  onChange: (value: ProblemAssessmentValues) => void;
}

export function ProblemAssessmentFields({ value, onChange }: Props) {
  const patch = (next: Partial<ProblemAssessmentValues>) => onChange({ ...value, ...next });
  const isAi = value.type === "AI_ASSISTED";
  const isPrompt = value.type === "PROMPT_ENGINEERING";

  return (
    <Card className="border-violet-500/20 bg-violet-500/[0.02]">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <BrainCircuit className="h-5 w-5 text-violet-300" />
          Assessment behavior
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Choose how this problem is executed inside a unified assessment. Existing STANDARD
          problems keep the Judge0 workflow.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label className="text-foreground">Problem type</Label>
            <Select
              value={value.type}
              onValueChange={(type: ProblemType) =>
                patch({
                  type,
                  aiSubtype: type === "AI_ASSISTED" ? value.aiSubtype || "DEBUGGING" : null,
                  aiEnabled: type === "AI_ASSISTED",
                })
              }
            >
              <SelectTrigger className="border-input bg-background text-foreground">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="STANDARD">
                  <span className="flex items-center gap-2">
                    <Code2 className="h-4 w-4" />
                    Standard coding
                  </span>
                </SelectItem>
                <SelectItem value="AI_ASSISTED">
                  <span className="flex items-center gap-2">
                    <BrainCircuit className="h-4 w-4" />
                    AI-assisted coding
                  </span>
                </SelectItem>
                <SelectItem value="PROMPT_ENGINEERING">
                  <span className="flex items-center gap-2">
                    <LockKeyhole className="h-4 w-4" />
                    Prompt engineering
                  </span>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end">
            <Badge variant="outline" className="mb-0.5 border-violet-500/30 text-violet-300">
              {isAi
                ? "AI assistance is scoped and budgeted"
                : isPrompt
                  ? "Visible tests + durable hidden-test grading"
                  : "Judge0 code execution"}
            </Badge>
          </div>
        </div>

        {isAi && (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label className="text-foreground">AI task mode</Label>
                <Select
                  value={value.aiSubtype || "DEBUGGING"}
                  onValueChange={(aiSubtype: AiSubtype) => patch({ aiSubtype })}
                >
                  <SelectTrigger className="border-input bg-background text-foreground">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="DEBUGGING">Debugging</SelectItem>
                    <SelectItem value="FEATURE_DEVELOPMENT">Feature development</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label className="text-foreground">Token budget</Label>
                <Input
                  type="number"
                  min={100}
                  max={100000}
                  value={value.aiTokenBudget ?? 4000}
                  onChange={(event) => patch({ aiTokenBudget: Number(event.target.value) || 100 })}
                  className="border-input bg-background text-foreground"
                />
              </div>
              <div className="flex items-end gap-3 rounded-lg border border-border bg-background p-3">
                <Switch
                  checked={value.aiAllowedFullCode}
                  onCheckedChange={(aiAllowedFullCode) => patch({ aiAllowedFullCode })}
                />
                <div>
                  <Label className="text-foreground">Allow full code</Label>
                  <p className="text-xs text-muted-foreground">Otherwise ask for guidance only.</p>
                </div>
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-foreground">Starter code (optional)</Label>
              <Textarea
                value={
                  typeof value.starterCode === "string"
                    ? value.starterCode
                    : JSON.stringify(value.starterCode, null, 2)
                }
                onChange={(event) => patch({ starterCode: event.target.value })}
                rows={5}
                placeholder={
                  'A language-neutral scaffold or JSON map, e.g. {"python":"...","cpp":"..."}'
                }
                className="border-input bg-background font-mono text-foreground"
              />
              <p className="text-xs text-muted-foreground">
                Use one scaffold for every language or a JSON object keyed by language (cpp, python,
                java, javascript, etc.).
              </p>
            </div>
            <div className="space-y-2">
              <Label className="text-foreground">Admin system guidance (optional)</Label>
              <Textarea
                value={value.aiSystemPrompt}
                onChange={(event) => patch({ aiSystemPrompt: event.target.value })}
                rows={4}
                placeholder="Additional constraints for the assistant; candidates cannot edit this."
                className="border-input bg-background text-foreground"
              />
            </div>
          </>
        )}
        {isPrompt && (
          <div className="flex items-start gap-2 rounded-lg border border-border bg-background p-3 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-violet-300" />
            Prompt problems use the visible test cases for local iteration and run hidden cases
            asynchronously at final submission. Configure evaluator types on each test case below.
          </div>
        )}
      </CardContent>
    </Card>
  );
}
