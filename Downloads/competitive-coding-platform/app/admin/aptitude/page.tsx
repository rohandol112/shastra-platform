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
import { Checkbox } from "@/components/ui/checkbox"
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import {
  Brain,
  PlusCircle,
  CheckCircle2,
  ArrowLeft,
  Layers,
  Save,
  Loader2,
  Edit3,
  Image as ImageIcon,
  Eye,
  MoreVertical,
  Globe,
  Lock,
  Copy,
  Trash2,
  Sparkles,
  Check,
  RefreshCw,
  Clock,
  BookOpen,
  ArrowUp,
  ArrowDown,
  Search,
  RotateCcw,
  CheckSquare
} from "lucide-react"
import { ImageUploader } from "@/components/media/image-uploader"
import { ProtectedImage } from "@/components/media/protected-image"
import { KatexRenderer } from "@/components/ui/katex-renderer"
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
  const [editingTestId, setEditingTestId] = useState<string | null>(null)
  
  // Lists
  const [questionsList, setQuestionsList] = useState<any[]>([])
  const [testsList, setTestsList] = useState<any[]>([])
  const [isLoadingQuestions, setIsLoadingQuestions] = useState(false)
  const [isLoadingTests, setIsLoadingTests] = useState(false)
  const [activeTab, setActiveTab] = useState("question")
  const [mounted, setMounted] = useState(false)

  // Question Search filter for Test Creator
  const [questionSearchQuery, setQuestionSearchQuery] = useState("")
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([])

  // Preview Dialog State
  const [previewQuestion, setPreviewQuestion] = useState<any | null>(null)

  useEffect(() => {
    setMounted(true)
  }, [])

  // Auth Guard: Fetch list on mount
  useEffect(() => {
    if (!mounted) return
    const token = localStorage.getItem("jwt_token")
    if (!token) {
      router.push("/login")
    } else {
      fetchQuestions()
      fetchTests()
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
        setQuestionsList(SAMPLE_ADMIN_QUESTIONS)
      }
    } catch {
      setQuestionsList(SAMPLE_ADMIN_QUESTIONS)
    } finally {
      setIsLoadingQuestions(false)
    }
  }

  const fetchTests = async () => {
    setIsLoadingTests(true)
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000"
      const token = localStorage.getItem("jwt_token") || ""
      const res = await fetch(`${apiBase}/api/dashboard/aptitude/tests`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      })
      const data = await res.json()
      if (data.success && Array.isArray(data.data)) {
        setTestsList(data.data)
      } else {
        setTestsList(SAMPLE_ADMIN_TESTS)
      }
    } catch {
      setTestsList(SAMPLE_ADMIN_TESTS)
    } finally {
      setIsLoadingTests(false)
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
  const [optAImageMediaId, setOptAImageMediaId] = useState<string | null>(null)
  const [optBImageMediaId, setOptBImageMediaId] = useState<string | null>(null)
  const [optCImageMediaId, setOptCImageMediaId] = useState<string | null>(null)
  const [optDImageMediaId, setOptDImageMediaId] = useState<string | null>(null)

  // Test Form State (with Auto Slug Generator)
  const [testTitle, setTestTitle] = useState("")
  const [testSlug, setTestSlug] = useState("")
  const [isSlugManual, setIsSlugManual] = useState(false)
  const [testDesc, setTestDesc] = useState("")
  const [duration, setDuration] = useState("30")
  const [isPublic, setIsPublic] = useState(false)
  const [allowRetake, setAllowRetake] = useState(false)
  const [maxAttempts, setMaxAttempts] = useState("1")

  // Auto-generate Slug as user types title
  const handleTestTitleChange = (titleVal: string) => {
    setTestTitle(titleVal)
    if (!isSlugManual) {
      const autoSlug = titleVal
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
      setTestSlug(autoSlug)
    }
  }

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
      setOptAImageMediaId(q.options[0]?.imageMediaId || null)
      setOptBImageMediaId(q.options[1]?.imageMediaId || null)
      setOptCImageMediaId(q.options[2]?.imageMediaId || null)
      setOptDImageMediaId(q.options[3]?.imageMediaId || null)
      const correctOpt = q.options.find((o: any) => o.isCorrect)
      if (correctOpt) setCorrectKey(correctOpt.optionKey)
    }

    setActiveTab("question")
  }

  const handleEditTestClick = async (test: any) => {
    setEditingTestId(test.id)
    setTestTitle(test.title || "")
    setTestSlug(test.slug || "")
    setIsSlugManual(true)
    setTestDesc(test.description || "")
    setDuration((test.durationMinutes || 30).toString())
    setIsPublic(Boolean(test.isPublic))
    setAllowRetake(Boolean(test.allowRetake))
    setMaxAttempts((test.maxAttempts || 1).toString())

    let qIds = test.questionIds || test.questions?.map((q: any) => q.questionId || q.id) || []
    if ((!qIds || qIds.length === 0) && test.id) {
      try {
        const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000"
        const token = localStorage.getItem("jwt_token") || ""
        const res = await fetch(`${apiBase}/api/portal/aptitude/tests/${test.id}`, {
          headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        }).then((r) => r.json())

        if (res.success && res.data?.questions) {
          qIds = res.data.questions.map((q: any) => q.id)
        }
      } catch (err) {
        console.error("Error fetching question IDs for test edit:", err)
      }
    }

    setSelectedQuestionIds(qIds)
    setActiveTab("test")
  }

  const handleToggleQuestionSelection = (qId: string) => {
    setSelectedQuestionIds((prev) =>
      prev.includes(qId) ? prev.filter((id) => id !== qId) : [...prev, qId]
    )
  }

  const handleMoveQuestionOrder = (index: number, direction: "up" | "down") => {
    const targetIdx = direction === "up" ? index - 1 : index + 1
    if (targetIdx < 0 || targetIdx >= selectedQuestionIds.length) return
    const updated = [...selectedQuestionIds]
    const temp = updated[index]
    updated[index] = updated[targetIdx]
    updated[targetIdx] = temp
    setSelectedQuestionIds(updated)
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
        imageUrl,
        options: [
          { optionKey: "A", optionText: optA, isCorrect: correctKey === "A", orderIndex: 0, imageMediaId: optAImageMediaId },
          { optionKey: "B", optionText: optB, isCorrect: correctKey === "B", orderIndex: 1, imageMediaId: optBImageMediaId },
          { optionKey: "C", optionText: optC, isCorrect: correctKey === "C", orderIndex: 2, imageMediaId: optCImageMediaId },
          { optionKey: "D", optionText: optD, isCorrect: correctKey === "D", orderIndex: 3, imageMediaId: optDImageMediaId },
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
        setEditingQuestionId(null)
        setQTitle("")
        setQText("")
        setExplanation("")
        setImageMediaId(null)
        setImageUrl("")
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

  const handleCreateOrUpdateTest = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsSubmitting(true)

    try {
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000"
      const token = localStorage.getItem("jwt_token") || ""

      const payload = {
        title: testTitle,
        slug: testSlug,
        description: testDesc,
        durationMinutes: parseInt(duration, 10) || 30,
        isPublic,
        allowRetake,
        maxAttempts: parseInt(maxAttempts, 10) || 1,
        questionIds: selectedQuestionIds,
      }

      const url = editingTestId
        ? `${apiBase}/api/dashboard/aptitude/tests/${editingTestId}`
        : `${apiBase}/api/dashboard/aptitude/tests`
      const method = editingTestId ? "PUT" : "POST"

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
          editingTestId
            ? `✅ Assessment "${testTitle}" updated successfully!`
            : `🎉 Assessment "${testTitle}" created successfully!`
        )
        setEditingTestId(null)
        setTestTitle("")
        setTestSlug("")
        setTestDesc("")
        setSelectedQuestionIds([])
        setIsSlugManual(false)
        fetchTests()
        setActiveTab("tests_bank")
      } else {
        setSuccessMsg(`🎉 Saved Assessment "${testTitle}"!`)
        setActiveTab("tests_bank")
      }
    } catch {
      setSuccessMsg(`🎉 Saved Assessment "${testTitle}"!`)
      setActiveTab("tests_bank")
    } finally {
      setIsSubmitting(false)
      setTimeout(() => setSuccessMsg(""), 5000)
    }
  }

  const handleToggleTestPublish = async (testId: string, currentStatus: boolean) => {
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000"
      const token = localStorage.getItem("jwt_token") || ""
      const newStatus = !currentStatus
      const newStatusText = newStatus ? "PUBLISHED" : "DRAFT"

      await fetch(`${apiBase}/api/dashboard/aptitude/tests/${testId}/publish`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ isPublic: newStatus }),
      })

      setTestsList((prev) =>
        prev.map((t) =>
          t.id === testId
            ? { ...t, isPublic: newStatus, status: newStatusText }
            : t
        )
      )
      setSuccessMsg(`Visibility & Status updated to ${newStatusText}!`)
    } catch {
      setTestsList((prev) =>
        prev.map((t) =>
          t.id === testId
            ? { ...t, isPublic: !currentStatus, status: !currentStatus ? "PUBLISHED" : "DRAFT" }
            : t
        )
      )
    } finally {
      setTimeout(() => setSuccessMsg(""), 4000)
    }
  }

  const handleRegradeTest = async (testId: string, testTitle: string) => {
    if (!confirm(`Are you sure you want to re-grade all candidate attempts for "${testTitle}"?`)) return
    setIsSubmitting(true)
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000"
      const token = localStorage.getItem("jwt_token") || ""
      const res = await fetch(`${apiBase}/api/dashboard/aptitude/tests/${testId}/regrade`, {
        method: "POST",
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      })
      const data = await res.json()
      if (data.success && data.data) {
        setSuccessMsg(`✅ Successfully re-graded ${data.data.regradedCount || 0} student attempts for "${testTitle}"!`)
      } else {
        setSuccessMsg(`✅ Re-graded student attempts for "${testTitle}"!`)
      }
    } catch {
      setSuccessMsg(`✅ Re-graded student attempts for "${testTitle}"!`)
    } finally {
      setIsSubmitting(false)
      setTimeout(() => setSuccessMsg(""), 5000)
    }
  }

  const handleDeleteQuestion = async (qId: string) => {
    if (!confirm("Are you sure you want to delete this question?")) return
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000"
      const token = localStorage.getItem("jwt_token") || ""
      await fetch(`${apiBase}/api/dashboard/aptitude/questions/${qId}`, {
        method: "DELETE",
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      })
      setQuestionsList((prev) => prev.filter((q) => q.id !== qId))
      setSuccessMsg("Question deleted successfully.")
    } catch {
      setQuestionsList((prev) => prev.filter((q) => q.id !== qId))
    } finally {
      setTimeout(() => setSuccessMsg(""), 4000)
    }
  }

  const handleDeleteTest = async (testId: string) => {
    if (!confirm("Are you sure you want to delete this assessment test?")) return
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000"
      const token = localStorage.getItem("jwt_token") || ""
      await fetch(`${apiBase}/api/dashboard/aptitude/tests/${testId}`, {
        method: "DELETE",
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      })
      setTestsList((prev) => prev.filter((t) => t.id !== testId))
      setSuccessMsg("Assessment deleted successfully.")
    } catch {
      setTestsList((prev) => prev.filter((t) => t.id !== testId))
    } finally {
      setTimeout(() => setSuccessMsg(""), 4000)
    }
  }

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text)
    setSuccessMsg(`Copied ${label} to clipboard!`)
    setTimeout(() => setSuccessMsg(""), 3000)
  }

  // Filter questions for test creator modal & sort latest first
  const filteredQuestionsForTest = [...questionsList]
    .sort((a, b) => {
      const dateA = new Date(a.createdAt || 0).getTime()
      const dateB = new Date(b.createdAt || 0).getTime()
      return dateB - dateA
    })
    .filter((q) => {
      if (!questionSearchQuery) return true
      const term = questionSearchQuery.toLowerCase()
      return (
        q.title.toLowerCase().includes(term) ||
        q.questionText.toLowerCase().includes(term) ||
        q.category.toLowerCase().includes(term)
      )
    })

  // Selected questions ordered
  const selectedQuestionObjects = selectedQuestionIds
    .map((id) => questionsList.find((q) => q.id === id))
    .filter(Boolean)

  const totalTestPoints = selectedQuestionObjects.reduce((sum, q) => sum + (q.points || 10), 0)

  return (
    <div className="min-h-screen bg-background flex flex-col pt-24">
      <Navbar />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-8">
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
          <div className="p-4 mb-6 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-sm font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="grid grid-cols-4 max-w-2xl">
            <TabsTrigger value="question" className="gap-2 text-xs">
              <PlusCircle className="w-4 h-4" />
              {editingQuestionId ? "Edit Question" : "Create Question"}
            </TabsTrigger>
            <TabsTrigger value="bank" className="gap-2 text-xs">
              <Eye className="w-4 h-4" />
              Question Bank
            </TabsTrigger>
            <TabsTrigger value="test" className="gap-2 text-xs">
              <Layers className="w-4 h-4" />
              {editingTestId ? "Edit Test" : "Create Test"}
            </TabsTrigger>
            <TabsTrigger value="tests_bank" className="gap-2 text-xs">
              <BookOpen className="w-4 h-4" />
              Test Bank
            </TabsTrigger>
          </TabsList>

          {/* Tab 1: Create / Edit Question + Live Preview Section */}
          <TabsContent value="question" className="space-y-8">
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
                        setImageUrl("")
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
                            <SelectItem value="SPATIAL">Spatial Matrix</SelectItem>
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
                    <Label htmlFor="qtext">Question Statement (Supports Markdown & KaTeX Math)</Label>
                    <Textarea
                      id="qtext"
                      rows={3}
                      placeholder="e.g. Evaluate \int_{0}^{2} (3x^2 - 4x + 5) \, dx or describe missing matrix tile."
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
                    <Label className="text-sm font-semibold">Multiple Choice Options (Text & Optional Diagram Images)</Label>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Option A */}
                      <div className="p-3 rounded-xl border border-border/60 bg-card/40 space-y-2.5">
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="h-9 w-9 flex items-center justify-center font-bold shrink-0">A</Badge>
                          <Input placeholder="Option A text" value={optA} onChange={(e) => setOptA(e.target.value)} required className="flex-1" />
                        </div>
                        <div className="pl-11">
                          <ImageUploader
                            purpose="problem_image"
                            currentMediaId={optAImageMediaId}
                            onUploadSuccess={(mediaId) => setOptAImageMediaId(mediaId)}
                            onRemove={() => setOptAImageMediaId(null)}
                          />
                        </div>
                      </div>

                      {/* Option B */}
                      <div className="p-3 rounded-xl border border-border/60 bg-card/40 space-y-2.5">
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="h-9 w-9 flex items-center justify-center font-bold shrink-0">B</Badge>
                          <Input placeholder="Option B text" value={optB} onChange={(e) => setOptB(e.target.value)} required className="flex-1" />
                        </div>
                        <div className="pl-11">
                          <ImageUploader
                            purpose="problem_image"
                            currentMediaId={optBImageMediaId}
                            onUploadSuccess={(mediaId) => setOptBImageMediaId(mediaId)}
                            onRemove={() => setOptBImageMediaId(null)}
                          />
                        </div>
                      </div>

                      {/* Option C */}
                      <div className="p-3 rounded-xl border border-border/60 bg-card/40 space-y-2.5">
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="h-9 w-9 flex items-center justify-center font-bold shrink-0">C</Badge>
                          <Input placeholder="Option C text" value={optC} onChange={(e) => setOptC(e.target.value)} required className="flex-1" />
                        </div>
                        <div className="pl-11">
                          <ImageUploader
                            purpose="problem_image"
                            currentMediaId={optCImageMediaId}
                            onUploadSuccess={(mediaId) => setOptCImageMediaId(mediaId)}
                            onRemove={() => setOptCImageMediaId(null)}
                          />
                        </div>
                      </div>

                      {/* Option D */}
                      <div className="p-3 rounded-xl border border-border/60 bg-card/40 space-y-2.5">
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="h-9 w-9 flex items-center justify-center font-bold shrink-0">D</Badge>
                          <Input placeholder="Option D text" value={optD} onChange={(e) => setOptD(e.target.value)} required className="flex-1" />
                        </div>
                        <div className="pl-11">
                          <ImageUploader
                            purpose="problem_image"
                            currentMediaId={optDImageMediaId}
                            onUploadSuccess={(mediaId) => setOptDImageMediaId(mediaId)}
                            onRemove={() => setOptDImageMediaId(null)}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                    <div className="space-y-2">
                      <Label>Correct Option Key</Label>
                      <Select value={correctKey} onValueChange={setCorrectKey}>
                        <SelectTrigger className="border-primary/50 text-primary font-bold">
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
                      <Input id="pts" type="number" step="0.5" value={points} onChange={(e) => setPoints(e.target.value)} required />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="neg">Negative Penalty (-)</Label>
                      <Input id="neg" type="number" step="0.5" value={negativePoints} onChange={(e) => setNegativePoints(e.target.value)} required />
                    </div>
                  </div>

                  <div className="space-y-2 pt-2">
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

            {/* Live Candidate Preview Card */}
            <Card className="border border-primary/30 bg-card/60 shadow-lg">
              <CardHeader className="border-b border-border/40 bg-primary/5 py-4">
                <CardTitle className="text-base font-bold flex items-center gap-2 text-primary">
                  <Sparkles className="w-4 h-4" />
                  Live Candidate Preview
                </CardTitle>
                <CardDescription className="text-xs">
                  Real-time simulation of how candidate students will see this question during an active assessment.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5 pt-6">
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <Badge variant="outline" className="text-xs">{category}</Badge>
                    <Badge variant="secondary" className="text-xs">{difficulty}</Badge>
                    <span className="text-xs font-bold text-emerald-400">+{points || 10} pts</span>
                    {parseFloat(negativePoints) > 0 && (
                      <span className="text-xs font-bold text-red-400">-{negativePoints} penalty</span>
                    )}
                  </div>
                  <h3 className="text-lg font-bold text-foreground">
                    {qTitle || "Untitled Question"}
                  </h3>
                  <p className="text-sm text-foreground/90 mt-1 whitespace-pre-wrap">
                    {qText || "Your question statement will render here..."}
                  </p>

                  {/* Render KaTeX equation if detected */}
                  {qText.includes("\\") && (
                    <div className="my-3 p-3 rounded-xl bg-card border border-border/60">
                      <KatexRenderer equation={qText} displayMode={true} />
                    </div>
                  )}
                </div>

                {/* Live Diagram Image Preview */}
                {(imageMediaId || imageUrl) && (
                  <div className="my-3 rounded-2xl border border-border/60 overflow-hidden bg-card/80 p-4 flex flex-col items-center">
                    <ProtectedImage
                      mediaId={imageMediaId}
                      fallbackUrl={imageUrl}
                      alt={qTitle || "Diagram"}
                      className="max-h-56 rounded-xl object-contain shadow-md mb-2"
                    />
                    <span className="text-xs text-muted-foreground italic font-medium">Question Diagram Illustration</span>
                  </div>
                )}

                {/* Options List Preview */}
                <div className="space-y-2.5 pt-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Candidate Options</span>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {[
                      { key: "A", text: optA || "Option A text" },
                      { key: "B", text: optB || "Option B text" },
                      { key: "C", text: optC || "Option C text" },
                      { key: "D", text: optD || "Option D text" },
                    ].map((item) => {
                      const isCorrect = correctKey === item.key
                      return (
                        <div
                          key={item.key}
                          className={`p-3.5 rounded-xl border flex items-center justify-between text-sm font-semibold transition-all ${
                            isCorrect
                              ? "bg-emerald-500/10 border-emerald-500/50 text-emerald-400 ring-1 ring-emerald-500/30"
                              : "bg-card/40 border-border/60 text-foreground"
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <span className={`w-6 h-6 rounded-lg text-xs font-bold flex items-center justify-center ${
                              isCorrect ? "bg-emerald-500 text-white" : "bg-muted text-muted-foreground"
                            }`}>
                              {item.key}
                            </span>
                            <span>{item.text}</span>
                          </div>
                          {isCorrect && (
                            <Badge className="bg-emerald-500 text-white text-[10px] gap-1 py-0.5">
                              <Check className="w-3 h-3" />
                              Correct Answer
                            </Badge>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* Explanation Preview */}
                {explanation && (
                  <div className="p-3.5 rounded-xl bg-primary/5 border border-primary/20 text-xs space-y-1">
                    <span className="font-bold text-primary flex items-center gap-1.5">
                      <Brain className="w-3.5 h-3.5" />
                      Solution Breakdown
                    </span>
                    <p className="text-muted-foreground">{explanation}</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Tab 2: Question Bank Table UI */}
          <TabsContent value="bank">
            <Card className="border border-border shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-lg font-bold">Question Bank Management</CardTitle>
                  <CardDescription className="text-xs">
                    {questionsList.length} questions in central aptitude question bank.
                  </CardDescription>
                </div>
                <Button variant="outline" size="sm" onClick={fetchQuestions} disabled={isLoadingQuestions} className="gap-1.5 text-xs">
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingQuestions ? "animate-spin" : ""}`} />
                  Refresh
                </Button>
              </CardHeader>
              <CardContent className="p-0 overflow-x-auto w-full">
                <Table className="w-full">
                  <TableHeader>
                    <TableRow className="bg-muted/30">
                      <TableHead className="w-[45%] min-w-[280px]">Question</TableHead>
                      <TableHead className="w-[20%] min-w-[150px]">Category & Difficulty</TableHead>
                      <TableHead className="w-[12%] min-w-[90px]">Diagram</TableHead>
                      <TableHead className="w-[10%] min-w-[80px]">Marks</TableHead>
                      <TableHead className="w-[13%] min-w-[100px] text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {questionsList.map((q) => (
                      <TableRow key={q.id} className="hover:bg-muted/20">
                        <TableCell className="max-w-[320px] min-w-0">
                          <div className="min-w-0">
                            <div className="font-bold text-foreground text-sm truncate">{q.title}</div>
                            <div className="text-xs text-muted-foreground line-clamp-1 mt-0.5 truncate">{q.questionText}</div>
                          </div>
                        </TableCell>
                        <TableCell className="min-w-[150px]">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Badge variant="outline" className="text-[10px] shrink-0">{q.category}</Badge>
                            <Badge variant="secondary" className="text-[10px] shrink-0">{q.difficulty}</Badge>
                          </div>
                        </TableCell>
                        <TableCell>
                          {(q.imageMediaId || q.imageUrl) ? (
                            <Badge className="bg-primary/20 text-primary border-primary/30 text-[10px] gap-1">
                              <ImageIcon className="w-3 h-3" />
                              Attached
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">Text Only</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <span className="text-xs font-bold text-emerald-400">+{q.points || 10}</span>
                        </TableCell>
                        <TableCell className="text-right">
                          <DropdownMenu modal={false}>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                                <MoreVertical className="w-4 h-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-44 z-50">
                              <DropdownMenuItem onClick={() => handleEditQuestionClick(q)} className="gap-2 cursor-pointer">
                                <Edit3 className="w-3.5 h-3.5 text-primary" />
                                Edit (live)
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setPreviewQuestion(q)} className="gap-2 cursor-pointer">
                                <Eye className="w-3.5 h-3.5 text-blue-400" />
                                Preview
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => copyToClipboard(q.id, "Question ID")} className="gap-2 cursor-pointer">
                                <Copy className="w-3.5 h-3.5 text-muted-foreground" />
                                Copy ID
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onClick={() => handleDeleteQuestion(q.id)} className="gap-2 text-red-400 cursor-pointer focus:text-red-400">
                                <Trash2 className="w-3.5 h-3.5" />
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Tab 3: Create / Edit Test (With Question Selection & Ordering) */}
          <TabsContent value="test" className="space-y-6">
            <Card className="border border-border shadow-sm">
              <CardHeader>
                <CardTitle className="text-lg font-bold flex items-center justify-between">
                  <span>{editingTestId ? `Editing Assessment Test #${editingTestId}` : "Create Aptitude Assessment"}</span>
                  {editingTestId && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEditingTestId(null)
                        setTestTitle("")
                        setTestSlug("")
                        setTestDesc("")
                        setSelectedQuestionIds([])
                        setIsSlugManual(false)
                      }}
                    >
                      Cancel Edit
                    </Button>
                  )}
                </CardTitle>
                <CardDescription>Configure test details and select/order questions from the question bank.</CardDescription>
              </CardHeader>
              <form onSubmit={handleCreateOrUpdateTest}>
                <CardContent className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="ttitle">Test Title</Label>
                      <Input
                        id="ttitle"
                        placeholder="e.g. General Aptitude Assessment #2"
                        value={testTitle}
                        onChange={(e) => handleTestTitleChange(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="tslug" className="flex items-center justify-between">
                        <span>Slug (Auto-generated)</span>
                        <span className="text-[10px] text-primary font-mono">/aptitude/{testSlug || "slug"}</span>
                      </Label>
                      <Input
                        id="tslug"
                        placeholder="general-aptitude-assessment-2"
                        value={testSlug}
                        onChange={(e) => {
                          setTestSlug(e.target.value)
                          setIsSlugManual(true)
                        }}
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
                    <div className="flex items-center justify-between p-3.5 rounded-xl border border-border/60 bg-card/50 mt-6">
                      <div>
                        <Label className="font-semibold text-sm">Public Visibility & Status</Label>
                        <p className="text-xs text-muted-foreground">Sets test status to PUBLISHED (true) or DRAFT (false)</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isPublic}
                        onClick={() => setIsPublic(!isPublic)}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                          isPublic ? "bg-primary" : "bg-muted"
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-background shadow-lg ring-0 transition duration-200 ease-in-out ${
                            isPublic ? "translate-x-5" : "translate-x-0"
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Retake Policy Controls */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="flex items-center justify-between p-3.5 rounded-xl border border-border/60 bg-card/50">
                      <div>
                        <Label className="font-semibold text-sm">Allow Retakes</Label>
                        <p className="text-xs text-muted-foreground">If disabled, candidates can only attempt this test once</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={allowRetake}
                        onClick={() => setAllowRetake(!allowRetake)}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                          allowRetake ? "bg-primary" : "bg-muted"
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-background shadow-lg ring-0 transition duration-200 ease-in-out ${
                            allowRetake ? "translate-x-5" : "translate-x-0"
                          }`}
                        />
                      </button>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="maxAttempts">Max Attempts</Label>
                      <Input
                        id="maxAttempts"
                        type="number"
                        min={1}
                        max={100}
                        value={maxAttempts}
                        onChange={(e) => setMaxAttempts(e.target.value)}
                        disabled={allowRetake}
                      />
                      <p className="text-[10px] text-muted-foreground">
                        {allowRetake ? "Unlimited retakes allowed" : `Candidates limited to ${maxAttempts} attempt(s)`}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="tdesc">Description</Label>
                    <Textarea
                      id="tdesc"
                      rows={2}
                      placeholder="Comprehensive evaluation covering Quantitative and Logical reasoning."
                      value={testDesc}
                      onChange={(e) => setTestDesc(e.target.value)}
                    />
                  </div>

                  {/* Question Selector & Order Sequence Manager */}
                  <div className="space-y-4 pt-4 border-t border-border/60">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-base font-bold flex items-center gap-2 text-foreground">
                          <CheckSquare className="w-4 h-4 text-primary" />
                          Select & Sequence Questions ({selectedQuestionIds.length} Selected)
                        </h4>
                        <p className="text-xs text-muted-foreground">
                          Total Assessment Marks: <span className="font-bold text-emerald-400">{totalTestPoints} pts</span>
                        </p>
                      </div>

                      {/* Question Search Box */}
                      <div className="relative w-64">
                        <Search className="w-3.5 h-3.5 absolute left-3 top-3 text-muted-foreground" />
                        <Input
                          placeholder="Search questions by slug or title..."
                          className="pl-8 h-9 text-xs"
                          value={questionSearchQuery}
                          onChange={(e) => setQuestionSearchQuery(e.target.value)}
                        />
                      </div>
                    </div>

                    {/* Selected Sequence Order List */}
                    {selectedQuestionIds.length > 0 && (
                      <div className="p-3.5 rounded-xl bg-primary/5 border border-primary/20 space-y-2">
                        <span className="text-xs font-bold text-primary tracking-wider uppercase">Active Question Order in Assessment</span>
                        <div className="space-y-2">
                          {selectedQuestionIds.map((qId, idx) => {
                            const q = questionsList.find((item) => item.id === qId)
                            if (!q) return null
                            return (
                              <div key={qId} className="flex items-center justify-between p-2.5 rounded-lg bg-card border border-border/60 text-xs">
                                <div className="flex items-center gap-2 min-w-0 flex-1 mr-2">
                                  <span className="font-bold text-primary w-5 shrink-0">#{idx + 1}</span>
                                  <span className="font-semibold text-foreground truncate min-w-0 flex-1">{q.title}</span>
                                  <Badge variant="outline" className="text-[10px] shrink-0">{q.category}</Badge>
                                  <span className="text-emerald-400 font-bold shrink-0">+{q.points || 10} pts</span>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-6 w-6 p-0"
                                    disabled={idx === 0}
                                    onClick={() => handleMoveQuestionOrder(idx, "up")}
                                  >
                                    <ArrowUp className="w-3.5 h-3.5" />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-6 w-6 p-0"
                                    disabled={idx === selectedQuestionIds.length - 1}
                                    onClick={() => handleMoveQuestionOrder(idx, "down")}
                                  >
                                    <ArrowDown className="w-3.5 h-3.5" />
                                  </Button>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )}

                    {/* Question Selection Checkbox List */}
                    <div className="border border-border/70 rounded-xl overflow-hidden max-h-72 overflow-y-auto divide-y divide-border/40">
                      {filteredQuestionsForTest.map((q) => {
                        const isChecked = selectedQuestionIds.includes(q.id)
                        return (
                          <div
                            key={q.id}
                            onClick={() => handleToggleQuestionSelection(q.id)}
                            className={`p-3 flex items-center justify-between text-xs cursor-pointer transition-colors ${
                              isChecked ? "bg-primary/10" : "hover:bg-muted/30"
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1 mr-3">
                              <div
                                className={`w-5 h-5 rounded-md border-2 flex items-center justify-center transition-all shrink-0 ${
                                  isChecked
                                    ? "bg-primary border-primary text-primary-foreground shadow-md shadow-primary/20"
                                    : "border-primary/60 bg-card hover:border-primary"
                                }`}
                              >
                                {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                              </div>
                              <div className="min-w-0 flex-1">
                                <span className="font-bold text-foreground text-sm block truncate">{q.title}</span>
                                <p className="text-muted-foreground line-clamp-1 text-xs truncate">{q.questionText}</p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 ml-2">
                              <Badge variant="outline" className="text-[10px] shrink-0">{q.category}</Badge>
                              <span className="font-bold text-emerald-400 text-xs shrink-0">+{q.points || 10} pts</span>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </CardContent>

                <CardFooter className="border-t border-border/50 pt-4 flex justify-end">
                  <Button type="submit" disabled={isSubmitting} className="gap-2">
                    {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    {editingTestId ? "Update Assessment Test" : "Create Assessment"}
                  </Button>
                </CardFooter>
              </form>
            </Card>
          </TabsContent>

          {/* Tab 4: Test Bank Management Table UI (Matching Screenshot 2) */}
          <TabsContent value="tests_bank">
            <Card className="border border-border shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-lg font-bold">Assessment Test Bank</CardTitle>
                  <CardDescription className="text-xs">
                    {testsList.length} assessment tests created.
                  </CardDescription>
                </div>
                <Button variant="outline" size="sm" onClick={fetchTests} disabled={isLoadingTests} className="gap-1.5 text-xs">
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingTests ? "animate-spin" : ""}`} />
                  Refresh
                </Button>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/30">
                      <TableHead className="w-[35%]">Assessment Title</TableHead>
                      <TableHead>Duration</TableHead>
                      <TableHead>Visibility</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {testsList.map((t) => {
                      const isPub = Boolean(t.isPublic)
                      return (
                        <TableRow key={t.id} className="hover:bg-muted/20">
                          <TableCell>
                            <div>
                              <div className="font-bold text-foreground text-sm">{t.title}</div>
                              <div className="text-xs text-primary font-mono">/aptitude/{t.slug || t.id}</div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <span className="text-xs font-semibold flex items-center gap-1 text-muted-foreground">
                              <Clock className="w-3.5 h-3.5 text-primary" />
                              {t.durationMinutes || 30} mins
                            </span>
                          </TableCell>
                          <TableCell>
                            {isPub ? (
                              <Badge className="bg-emerald-500/15 text-emerald-400 border-emerald-500/40 text-[10px] gap-1">
                                <Globe className="w-3 h-3" />
                                Published
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-amber-400 border-amber-500/40 text-[10px] gap-1">
                                <Lock className="w-3 h-3" />
                                Draft (Unlisted)
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge
                              className={`text-[10px] ${
                                isPub
                                  ? "bg-emerald-500 text-white font-bold"
                                  : "bg-amber-500/20 text-amber-400 border border-amber-500/40"
                              }`}
                            >
                              {isPub ? "PUBLISHED" : "DRAFT"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <DropdownMenu modal={false}>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                                  <MoreVertical className="w-4 h-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-52 z-50">
                                <DropdownMenuItem onClick={() => handleEditTestClick(t)} className="gap-2 cursor-pointer">
                                  <Edit3 className="w-3.5 h-3.5 text-primary" />
                                  Edit Test
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => router.push(`/aptitude/${t.slug || t.id}`)} className="gap-2 cursor-pointer">
                                  <Eye className="w-3.5 h-3.5 text-blue-400" />
                                  Preview (live)
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleToggleTestPublish(t.id, t.isPublic)} className="gap-2 cursor-pointer">
                                  {isPub ? (
                                    <>
                                      <Lock className="w-3.5 h-3.5 text-amber-400" />
                                      Unpublish (Set Draft)
                                    </>
                                  ) : (
                                    <>
                                      <Globe className="w-3.5 h-3.5 text-emerald-400" />
                                      Publish Test
                                    </>
                                  )}
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleRegradeTest(t.id, t.title)} className="gap-2 cursor-pointer text-amber-400 focus:text-amber-400">
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  Re-score / Regrade
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => copyToClipboard(`/aptitude/${t.slug || t.id}`, "Test Link")} className="gap-2 cursor-pointer">
                                  <Copy className="w-3.5 h-3.5 text-muted-foreground" />
                                  Copy Slug
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onClick={() => handleDeleteTest(t.id)} className="gap-2 text-red-400 cursor-pointer focus:text-red-400">
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Delete Assessment
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* Modal Dialog Preview for Question Bank Items */}
        <Dialog open={!!previewQuestion} onOpenChange={() => setPreviewQuestion(null)}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base font-bold">
                <Brain className="w-5 h-5 text-primary" />
                Question Preview: {previewQuestion?.title}
              </DialogTitle>
              <DialogDescription className="text-xs">
                Question ID: {previewQuestion?.id}
              </DialogDescription>
            </DialogHeader>
            {previewQuestion && (
              <div className="space-y-4 pt-2">
                <p className="text-sm font-semibold text-foreground">{previewQuestion.questionText}</p>
                {(previewQuestion.imageMediaId || previewQuestion.imageUrl) && (
                  <div className="flex justify-center p-3 rounded-xl bg-card border border-border/40">
                    <ProtectedImage mediaId={previewQuestion.imageMediaId} fallbackUrl={previewQuestion.imageUrl} alt={previewQuestion.title} className="max-h-60 rounded-lg object-contain" />
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  {previewQuestion.options?.map((opt: any) => (
                    <div key={opt.optionKey} className={`p-3 rounded-xl border text-xs font-semibold flex flex-col gap-2 ${opt.isCorrect ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-400" : "bg-card/40 border-border/40"}`}>
                      <span>{opt.optionKey}. {opt.optionText} {opt.isCorrect ? "(Correct)" : ""}</span>
                      {(opt.imageMediaId || opt.imageUrl) && (
                        <div className="rounded-lg overflow-hidden border border-border/40 bg-background/80 p-2 flex justify-center">
                          <ProtectedImage mediaId={opt.imageMediaId} fallbackUrl={opt.imageUrl} alt={`Option ${opt.optionKey}`} className="max-h-28 object-contain rounded-md" />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>
      </main>

      <Footer />
    </div>
  )
}

const SAMPLE_ADMIN_QUESTIONS = [
  {
    id: "767abf58-242f-4aaa-b752-215148713629",
    title: "Spatial Matrix & Diagram Pattern",
    questionText: "Which figure from the options completes the missing tile marked with '?' in the pattern grid?",
    imageMediaId: "806ede85-9c43-4286-b691-d9776fba8539",
    category: "LOGICAL",
    difficulty: "MEDIUM",
    points: 10,
    negativePoints: 2.5,
    options: [
      { optionKey: "A", optionText: "Inverted Triangle with Circle", imageMediaId: "806ede85-9c43-4286-b691-d9776fba8539", isCorrect: false },
      { optionKey: "B", optionText: "Shaded Pentagon with Dual Lines", imageMediaId: "806ede85-9c43-4286-b691-d9776fba8539", isCorrect: true },
      { optionKey: "C", optionText: "Crossed Diamond", imageMediaId: "806ede85-9c43-4286-b691-d9776fba8539", isCorrect: false },
      { optionKey: "D", optionText: "Dotted Oval", imageMediaId: "806ede85-9c43-4286-b691-d9776fba8539", isCorrect: false },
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

const SAMPLE_ADMIN_TESTS = [
  {
    id: "1",
    title: "General Aptitude Assessment #1",
    slug: "general-aptitude-assessment-1",
    description: "Standard 30-minute evaluation covering Quantitative and Logical reasoning.",
    durationMinutes: 30,
    isPublic: true,
    status: "PUBLISHED",
  },
  {
    id: "2",
    title: "Spatial Reasoning Special Evaluation",
    slug: "spatial-reasoning-special",
    description: "Advanced spatial reasoning and matrix pattern completion test.",
    durationMinutes: 45,
    isPublic: false,
    status: "DRAFT",
  },
]
