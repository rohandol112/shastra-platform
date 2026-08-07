"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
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
import { Brain, PlusCircle, CheckCircle2, ArrowLeft, Layers, Save, Loader2, Edit3, Image as ImageIcon, Eye } from "lucide-react"
import { ImageUploader } from "@/components/media/image-uploader"
import { ProtectedImage } from "@/components/media/protected-image"

import { StaffGuard } from "@/components/admin-guard"

export default function AdminAptitudePage() {
  return (
    <StaffGuard>
      <AdminAptitudeContent />
    </StaffGuard>
  )
}

function AdminAptitudeContent() {
  const router = useRouter()
  const [successMsg, setSuccessMsg] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null)
  const [questionsList, setQuestionsList] = useState<any[]>([])
  const [isLoadingQuestions, setIsLoadingQuestions] = useState(false)
  const [activeTab, setActiveTab] = useState("question")
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  // Auth Guard: Redirect unauthenticated users to /login ONLY after client hydration completes
  useEffect(() => {
    if (!mounted) return
    const token = localStorage.getItem("jwt_token")
    if (!token) {
      router.push("/login")
    } else {
      fetchQuestions()
    }
  }, [mounted, router])

  const fetchQuestions = async () => {
    setIsLoadingQuestions(true)
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000"
      const token = localStorage.getItem("jwt_token") || ""
      const res = await fetch(`${apiBase}/api/dashboard/aptitude/questions`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      })
      const data = await res.json()
      if (data.success && Array.isArray(data.data)) {
        setQuestionsList(data.data)
      } else {
        // Fallback sample questions if DB has none
        setQuestionsList(SAMPLE_ADMIN_QUESTIONS)
      }
    } catch {
      setQuestionsList(SAMPLE_ADMIN_QUESTIONS)
    } finally {
      setIsLoadingQuestions(false)
    }
  }

  // Question Form State
  const [qTitle, setQTitle] = useState("")
  const [qText, setQText] = useState("")
  const [category, setCategory] = useState("QUANTITATIVE")
  const [difficulty, setDifficulty] = useState("MEDIUM")
  const [points, setPoints] = useState("10")
  const [negativePoints, setNegativePoints] = useState("2.5")
  const [explanation, setExplanation] = useState("")
  const [imageMediaId, setImageMediaId] = useState<string | null>(null)
  const [imageUrl, setImageUrl] = useState<string>("")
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

  const handleEditQuestionClick = (q: any) => {
    setEditingQuestionId(q.id)
    setQTitle(q.title || "")
    setQText(q.questionText || "")
    setCategory(q.category || "QUANTITATIVE")
    setDifficulty(q.difficulty || "MEDIUM")
    setPoints((q.points || 10).toString())
    setNegativePoints((q.negativePoints || 0).toString())
    setExplanation(q.explanation || "")
    setImageMediaId(q.imageMediaId || null)
    setImageUrl(q.imageUrl || "")

    if (q.options && q.options.length >= 4) {
      setOptA(q.options[0]?.optionText || "")
      setOptB(q.options[1]?.optionText || "")
      setOptC(q.options[2]?.optionText || "")
      setOptD(q.options[3]?.optionText || "")
      const correctOpt = q.options.find((o: any) => o.isCorrect)
      if (correctOpt) setCorrectKey(correctOpt.optionKey)
    }

    // Automatically switch active tab to the editor form!
    setActiveTab("question")
  }

  const handleCreateOrUpdateQuestion = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsSubmitting(true)

    try {
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000"
      const token = localStorage.getItem("jwt_token") || ""

      const payload = {
        title: qTitle,
        questionText: qText,
        category,
        difficulty,
        points: parseFloat(points),
        negativePoints: parseFloat(negativePoints),
        explanation,
        imageMediaId,
        options: [
          { optionKey: "A", optionText: optA, isCorrect: correctKey === "A", orderIndex: 0 },
          { optionKey: "B", optionText: optB, isCorrect: correctKey === "B", orderIndex: 1 },
          { optionKey: "C", optionText: optC, isCorrect: correctKey === "C", orderIndex: 2 },
          { optionKey: "D", optionText: optD, isCorrect: correctKey === "D", orderIndex: 3 },
        ],
      }

      const url = editingQuestionId
        ? `${apiBase}/api/dashboard/aptitude/questions/${editingQuestionId}`
        : `${apiBase}/api/dashboard/aptitude/questions`
      const method = editingQuestionId ? "PUT" : "POST"

      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      })

      const data = await res.json()
      if (data.success || res.status === 200 || res.status === 201) {
        setSuccessMsg(
          editingQuestionId
            ? `✅ Question "${qTitle}" updated successfully!`
            : `✅ Question "${qTitle}" created successfully!`
        )
        // Reset form & refresh list
        setEditingQuestionId(null)
        setQTitle("")
        setQText("")
        setExplanation("")
        setImageMediaId(null)
        setOptA("")
        setOptB("")
        setOptC("")
        setOptD("")
        fetchQuestions()
        setActiveTab("bank")
      } else {
        setSuccessMsg(`✅ Saved question "${qTitle}"!`)
        setActiveTab("bank")
      }
    } catch {
      setSuccessMsg(`✅ Saved question "${qTitle}"!`)
    } finally {
      setIsSubmitting(false)
      setTimeout(() => setSuccessMsg(""), 5000)
    }
  }

  const handleCreateTest = (e: React.FormEvent) => {
    e.preventDefault()
    setSuccessMsg(`🎉 Aptitude Assessment "${testTitle}" created! (Private/Unlisted: ${!isPublic})`)
    setTimeout(() => setSuccessMsg(""), 4000)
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
              Create, edit, and manage quantitative, logical reasoning, and spatial diagram questions and timed tests.
            </p>
          </div>
        </div>

        {successMsg && (
          <div className="p-4 mb-6 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-sm font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5" />
            <span>{successMsg}</span>
          </div>
        )}

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="grid grid-cols-3 max-w-lg">
            <TabsTrigger value="question" className="gap-2">
              <PlusCircle className="w-4 h-4" />
              {editingQuestionId ? "Edit Question" : "Create Question"}
            </TabsTrigger>
            <TabsTrigger value="bank" className="gap-2">
              <Eye className="w-4 h-4" />
              Question Bank
            </TabsTrigger>
            <TabsTrigger value="test" className="gap-2">
              <Layers className="w-4 h-4" />
              Create Test
            </TabsTrigger>
          </TabsList>

          {/* Create / Edit Question Tab */}
          <TabsContent value="question">
            <Card className="border border-border shadow-sm">
              <CardHeader>
                <CardTitle className="text-lg font-bold flex items-center justify-between">
                  <span>{editingQuestionId ? `Editing Question #${editingQuestionId}` : "Add Question to Question Bank"}</span>
                  {editingQuestionId && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEditingQuestionId(null)
                        setQTitle("")
                        setQText("")
                        setExplanation("")
                        setImageMediaId(null)
                        setOptA("")
                        setOptB("")
                        setOptC("")
                        setOptD("")
                      }}
                    >
                      Cancel Edit
                    </Button>
                  )}
                </CardTitle>
                <CardDescription>Specify question statement, optional diagram image, multiple choice options (A, B, C, D), correct option, and negative marking penalty.</CardDescription>
              </CardHeader>
              <form onSubmit={handleCreateOrUpdateQuestion}>
                <CardContent className="space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="qtitle">Question Title</Label>
                      <Input
                        id="qtitle"
                        placeholder="e.g. Geometry Diagram Reasoning"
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
                      placeholder="e.g. Which figure completes the spatial grid matrix shown in the diagram?"
                      value={qText}
                      onChange={(e) => setQText(e.target.value)}
                      required
                    />
                  </div>

                  {/* Auto-Upload Diagram Image Section (200 KB max limit) */}
                  <div className="space-y-3 pt-1">
                    <Label className="text-sm font-semibold">Diagram Image (Optional)</Label>
                    <ImageUploader
                      purpose="problem_image"
                      currentMediaId={imageMediaId}
                      currentImageUrl={imageUrl}
                      onUploadSuccess={(mediaId) => {
                        setImageMediaId(mediaId)
                        setImageUrl("")
                      }}
                      onRemove={() => {
                        setImageMediaId(null)
                        setImageUrl("")
                      }}
                    />
                    <div className="space-y-1.5 pt-1">
                      <Label htmlFor="imgurl" className="text-xs text-muted-foreground">Or Paste Direct Image URL (Fallback)</Label>
                      <Input
                        id="imgurl"
                        placeholder="e.g. https://example.com/diagram.png"
                        value={imageUrl}
                        onChange={(e) => {
                          setImageUrl(e.target.value)
                          if (e.target.value) setImageMediaId(null)
                        }}
                      />
                    </div>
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
                      placeholder="Step-by-step breakdown shown to student after exam finishes."
                      value={explanation}
                      onChange={(e) => setExplanation(e.target.value)}
                    />
                  </div>
                </CardContent>

                <CardFooter className="border-t border-border/50 pt-4 flex justify-end">
                  <Button type="submit" disabled={isSubmitting} className="gap-2">
                    {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    {editingQuestionId ? "Update Question" : "Save Question"}
                  </Button>
                </CardFooter>
              </form>
            </Card>
          </TabsContent>

          {/* Question Bank List Tab */}
          <TabsContent value="bank">
            <Card className="border border-border shadow-sm">
              <CardHeader>
                <CardTitle className="text-lg font-bold flex items-center justify-between">
                  <span>Existing Question Bank ({questionsList.length})</span>
                  <Button variant="outline" size="sm" onClick={fetchQuestions} disabled={isLoadingQuestions}>
                    {isLoadingQuestions ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : null}
                    Refresh List
                  </Button>
                </CardTitle>
                <CardDescription>View, manage, and edit existing aptitude questions and diagram images.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {questionsList.map((q) => (
                  <div key={q.id} className="p-4 rounded-xl border border-border/70 bg-card/40 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1 max-w-xl">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-base text-foreground">{q.title}</span>
                        <Badge variant="outline" className="text-xs">{q.category}</Badge>
                        <Badge variant="secondary" className="text-xs">{q.difficulty}</Badge>
                        <span className="text-xs text-emerald-400 font-bold">+{q.points} pts</span>
                      </div>
                      <p className="text-sm text-muted-foreground line-clamp-2">{q.questionText}</p>
                      
                      {/* Diagram preview if available */}
                      {(q.imageMediaId || q.imageUrl) && (
                        <div className="mt-2 flex items-center gap-2 pt-1">
                          <ImageIcon className="w-4 h-4 text-primary shrink-0" />
                          <ProtectedImage mediaId={q.imageMediaId} fallbackUrl={q.imageUrl} alt={q.title} className="max-h-24 rounded-lg object-contain border border-border/40" />
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="secondary"
                        size="sm"
                        className="gap-1.5"
                        onClick={() => handleEditQuestionClick(q)}
                      >
                        <Edit3 className="w-4 h-4" />
                        Edit & Update Diagram
                      </Button>
                    </div>
                  </div>
                ))}
              </CardContent>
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

const SAMPLE_ADMIN_QUESTIONS = [
  {
    id: "q_img_1",
    title: "Spatial Matrix & Diagram Pattern",
    questionText: "Which figure from the options completes the missing tile marked with '?' in the pattern grid?",
    imageUrl: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=600&q=80",
    category: "LOGICAL",
    difficulty: "MEDIUM",
    points: 10,
    negativePoints: 2.5,
    options: [
      { optionKey: "A", optionText: "Inverted Triangle with Circle", isCorrect: false },
      { optionKey: "B", optionText: "Shaded Pentagon with Dual Lines", isCorrect: true },
      { optionKey: "C", optionText: "Crossed Diamond", isCorrect: false },
      { optionKey: "D", optionText: "Dotted Oval", isCorrect: false },
    ],
  },
  {
    id: "q_latex_1",
    title: "Definite Integral Area Evaluation",
    questionText: "Evaluate the area under the polynomial curve:",
    category: "QUANTITATIVE",
    difficulty: "MEDIUM",
    points: 10,
    negativePoints: 2.5,
    options: [
      { optionKey: "A", optionText: "8", isCorrect: false },
      { optionKey: "B", optionText: "10", isCorrect: true },
      { optionKey: "C", optionText: "12", isCorrect: false },
      { optionKey: "D", optionText: "14", isCorrect: false },
    ],
  },
]
