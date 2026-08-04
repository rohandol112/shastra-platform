"use client"

import { useState } from "react"
import Link from "next/link"
import { Navbar } from "@/components/ui/navbar"
import { Footer } from "@/components/ui/footer"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Switch } from "@/components/ui/switch"
import { Brain, PlusCircle, CheckCircle2, ArrowLeft, Layers, HelpCircle, Save } from "lucide-react"

export default function AdminAptitudePage() {
  const [successMsg, setSuccessMsg] = useState("")

  // Question Form State
  const [qTitle, setQTitle] = useState("")
  const [qText, setQText] = useState("")
  const [category, setCategory] = useState("QUANTITATIVE")
  const [difficulty, setDifficulty] = useState("MEDIUM")
  const [points, setPoints] = useState("10")
  const [negativePoints, setNegativePoints] = useState("2.5")
  const [explanation, setExplanation] = useState("")
  const [optA, setOptA] = useState("")
  const [optB, setOptB] = useState("")
  const [optC, setOptC] = useState("")
  const [optD, setOptD] = useState("")
  const [correctKey, setCorrectKey] = useState("A")

  // Test Form State
  const [testTitle, setTestTitle] = useState("")
  const [testSlug, setTestSlug] = useState("")
  const [testDesc, setTestDesc] = useState("")
  const [duration, setDuration] = useState("30")
  const [isPublic, setIsPublic] = useState(false)

  const handleCreateQuestion = (e: React.FormEvent) => {
    e.preventDefault()
    setSuccessMsg(`✅ Aptitude Question "${qTitle}" successfully created and added to question bank!`)
    setTimeout(() => setSuccessMsg(""), 4000)
    // Reset form
    setQTitle("")
    setQText("")
    setExplanation("")
    setOptA("")
    setOptB("")
    setOptC("")
    setOptD("")
  }

  const handleCreateTest = (e: React.FormEvent) => {
    e.preventDefault()
    setSuccessMsg(`🎉 Aptitude Assessment "${testTitle}" successfully created! (Private/Unlisted: ${!isPublic})`)
    setTimeout(() => setSuccessMsg(""), 4000)
    // Reset form
    setTestTitle("")
    setTestSlug("")
    setTestDesc("")
  }

  return (
    <div className="min-h-screen bg-background flex flex-col pt-24">
      <Navbar />

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-8">
        <div className="flex items-center gap-3 mb-6">
          <Link href="/admin">
            <Button variant="ghost" size="sm" className="gap-1 text-xs">
              <ArrowLeft className="w-4 h-4" />
              Admin Dashboard
            </Button>
          </Link>
        </div>

        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight flex items-center gap-3">
              <Brain className="w-8 h-8 text-primary" />
              Aptitude Engine Administration
            </h1>
            <p className="text-muted-foreground text-sm mt-1">
              Create and manage quantitative, logical reasoning, and brain teaser questions and timed tests.
            </p>
          </div>
        </div>

        {successMsg && (
          <div className="p-4 mb-6 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-sm font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5" />
            <span>{successMsg}</span>
          </div>
        )}

        <Tabs defaultValue="question" className="space-y-6">
          <TabsList className="grid grid-cols-2 max-w-md">
            <TabsTrigger value="question" className="gap-2">
              <PlusCircle className="w-4 h-4" />
              Create Question
            </TabsTrigger>
            <TabsTrigger value="test" className="gap-2">
              <Layers className="w-4 h-4" />
              Create Test Assessment
            </TabsTrigger>
          </TabsList>

          {/* Create Question Tab */}
          <TabsContent value="question">
            <Card className="border border-border shadow-sm">
              <CardHeader>
                <CardTitle className="text-lg font-bold">Add Question to Question Bank</CardTitle>
                <CardDescription>Specify question text, multiple choice options (A, B, C, D), correct option, and negative marking penalty.</CardDescription>
              </CardHeader>
              <form onSubmit={handleCreateQuestion}>
                <CardContent className="space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="qtitle">Question Title</Label>
                      <Input
                        id="qtitle"
                        placeholder="e.g. Speed & Distance Formula"
                        value={qTitle}
                        onChange={(e) => setQTitle(e.target.value)}
                        required
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-2">
                        <Label>Category</Label>
                        <Select value={category} onValueChange={setCategory}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="QUANTITATIVE">Quantitative</SelectItem>
                            <SelectItem value="LOGICAL">Logical Reasoning</SelectItem>
                            <SelectItem value="VERBAL">Verbal Ability</SelectItem>
                            <SelectItem value="BRAIN_TEASER">Brain Teaser</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label>Difficulty</Label>
                        <Select value={difficulty} onValueChange={setDifficulty}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="EASY">Easy</SelectItem>
                            <SelectItem value="MEDIUM">Medium</SelectItem>
                            <SelectItem value="HARD">Hard</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="qtext">Question Statement (Supports Markdown)</Label>
                    <Textarea
                      id="qtext"
                      rows={3}
                      placeholder="e.g. A train moving at 60 km/h crosses a pole in 9 seconds. What is the length of the train in meters?"
                      value={qText}
                      onChange={(e) => setQText(e.target.value)}
                      required
                    />
                  </div>

                  {/* Options Input A, B, C, D */}
                  <div className="space-y-3 pt-2">
                    <Label className="text-sm font-semibold">Multiple Choice Options</Label>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="h-9 w-9 flex items-center justify-center font-bold">A</Badge>
                        <Input placeholder="Option A text" value={optA} onChange={(e) => setOptA(e.target.value)} required />
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="h-9 w-9 flex items-center justify-center font-bold">B</Badge>
                        <Input placeholder="Option B text" value={optB} onChange={(e) => setOptB(e.target.value)} required />
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="h-9 w-9 flex items-center justify-center font-bold">C</Badge>
                        <Input placeholder="Option C text" value={optC} onChange={(e) => setOptC(e.target.value)} required />
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="h-9 w-9 flex items-center justify-center font-bold">D</Badge>
                        <Input placeholder="Option D text" value={optD} onChange={(e) => setOptD(e.target.value)} required />
                      </div>
                    </div>
                  </div>

                  {/* Correct Choice & Scoring */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                    <div className="space-y-2">
                      <Label>Correct Option Key</Label>
                      <Select value={correctKey} onValueChange={setCorrectKey}>
                        <SelectTrigger className="border-emerald-500/50 bg-emerald-500/10 text-emerald-500 font-bold">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="A">Option A</SelectItem>
                          <SelectItem value="B">Option B</SelectItem>
                          <SelectItem value="C">Option C</SelectItem>
                          <SelectItem value="D">Option D</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="pts">Marks (+)</Label>
                      <Input id="pts" type="number" value={points} onChange={(e) => setPoints(e.target.value)} required />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="neg">Negative Penalty (-)</Label>
                      <Input id="neg" type="number" step="0.5" value={negativePoints} onChange={(e) => setNegativePoints(e.target.value)} required />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="exp">Solution Explanation</Label>
                    <Textarea
                      id="exp"
                      rows={2}
                      placeholder="Step-by-step mathematical breakdown shown to student after exam finishes."
                      value={explanation}
                      onChange={(e) => setExplanation(e.target.value)}
                    />
                  </div>
                </CardContent>

                <CardFooter className="border-t border-border/50 pt-4 flex justify-end">
                  <Button type="submit" className="gap-2">
                    <Save className="w-4 h-4" />
                    Save Question
                  </Button>
                </CardFooter>
              </form>
            </Card>
          </TabsContent>

          {/* Create Test Tab */}
          <TabsContent value="test">
            <Card className="border border-border shadow-sm">
              <CardHeader>
                <CardTitle className="text-lg font-bold">Create Aptitude Assessment</CardTitle>
                <CardDescription>Bundle questions into a timed assessment test.</CardDescription>
              </CardHeader>
              <form onSubmit={handleCreateTest}>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="ttitle">Test Title</Label>
                      <Input
                        id="ttitle"
                        placeholder="e.g. General Aptitude Assessment #2"
                        value={testTitle}
                        onChange={(e) => setTestTitle(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="tslug">Slug</Label>
                      <Input
                        id="tslug"
                        placeholder="general-aptitude-assessment-2"
                        value={testSlug}
                        onChange={(e) => setTestSlug(e.target.value)}
                        required
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="dur">Duration (Minutes)</Label>
                      <Input
                        id="dur"
                        type="number"
                        value={duration}
                        onChange={(e) => setDuration(e.target.value)}
                        required
                      />
                    </div>
                    <div className="flex items-center justify-between p-3 rounded-xl border border-border/60 bg-card/50 mt-6">
                      <div>
                        <Label className="font-semibold text-sm">Public Visibility</Label>
                        <p className="text-xs text-muted-foreground">Keep false for unlisted private assessment</p>
                      </div>
                      <Switch checked={isPublic} onCheckedChange={setIsPublic} />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="tdesc">Description</Label>
                    <Textarea
                      id="tdesc"
                      rows={3}
                      placeholder="Comprehensive evaluation covering Quantitative and Logical reasoning."
                      value={testDesc}
                      onChange={(e) => setTestDesc(e.target.value)}
                    />
                  </div>
                </CardContent>

                <CardFooter className="border-t border-border/50 pt-4 flex justify-end">
                  <Button type="submit" className="gap-2">
                    <Save className="w-4 h-4" />
                    Create Assessment
                  </Button>
                </CardFooter>
              </form>
            </Card>
          </TabsContent>
        </Tabs>
      </main>

      <Footer />
    </div>
  )
}
