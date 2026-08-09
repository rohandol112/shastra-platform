"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { Navbar } from "@/components/ui/navbar"
import { Footer } from "@/components/ui/footer"
import { Button } from "@/components/ui/button"
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Brain, Clock, Award, ArrowRight, Sparkles, BookOpen } from "lucide-react"

import { AuthGuard } from "@/components/admin-guard"

interface AptitudeTest {
  id: string
  title: string
  slug: string
  description: string
  durationMinutes: number
  totalMarks: number
  isPublic: boolean
  status: string
  createdAt: string
}

export default function AptitudeListPageWrapper() {
  return (
    <AuthGuard>
      <AptitudeListPage />
    </AuthGuard>
  )
}

function AptitudeListPage() {
  const [tests, setTests] = useState<AptitudeTest[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000"}/api/portal/aptitude/tests`)
      .then((res) => res.json())
      .then((res) => {
        if (res.success && Array.isArray(res.data)) {
          setTests(res.data)
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const publishedTests = tests.filter((t) => Boolean(t.isPublic))

  return (
    <div className="min-h-screen bg-background flex flex-col pt-24">
      <Navbar />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-8">
        {/* Header Hero Section */}
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-primary/10 via-secondary/10 to-primary/5 p-8 border border-border/50 mb-10">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-semibold mb-4">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Quantitative & Logical Reasoning</span>
            </div>
            <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl mb-3">
              Aptitude & Brain Assessments
            </h1>
            <p className="text-muted-foreground text-base leading-relaxed">
              Test your problem-solving speed, quantitative reasoning, and algorithmic puzzle skills with timed instant-graded assessments.
            </p>
          </div>
        </div>

        {/* Test List Grid */}
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold tracking-tight flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-primary" />
              Available Assessments
            </h2>
            <Badge variant="outline" className="text-xs">
              Instant Synchronous Grading
            </Badge>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {[1, 2].map((i) => (
                <div key={i} className="h-48 rounded-xl border border-border bg-card/50 animate-pulse p-6" />
              ))}
            </div>
          ) : publishedTests.length === 0 ? (
            <div className="p-12 rounded-2xl border border-dashed border-border/80 bg-card/40 text-center space-y-3">
              <Brain className="w-12 h-12 text-muted-foreground mx-auto opacity-70" />
              <h3 className="text-base font-bold text-foreground">No Public Assessments Available</h3>
              <p className="text-xs text-muted-foreground max-w-md mx-auto leading-relaxed">
                All assessments are currently in Draft status or unlisted. Check back soon when new tests are published by administrators!
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {publishedTests.map((test) => (
                <Card key={test.id} className="border border-border/60 hover:border-primary/50 transition-all duration-300 flex flex-col justify-between">
                  <CardHeader>
                    <div className="flex items-start justify-between gap-4 mb-2">
                      <CardTitle className="text-lg font-bold">{test.title}</CardTitle>
                      <Badge className="bg-emerald-500/15 text-emerald-400 border border-emerald-500/40 text-[10px]">
                        Published
                      </Badge>
                    </div>
                    <CardDescription className="text-sm line-clamp-2">{test.description || "Timed aptitude evaluation assessment."}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="flex items-center gap-6 text-xs text-muted-foreground">
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-secondary" />
                        <span>{test.durationMinutes || 30} Minutes</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Award className="w-4 h-4 text-primary" />
                        <span>{test.totalMarks || 50} Marks</span>
                      </div>
                    </div>
                  </CardContent>
                  <CardFooter className="pt-2 border-t border-border/40">
                    <Link href={`/aptitude/${test.slug || test.id}`} className="w-full">
                      <Button className="w-full justify-between group bg-primary hover:bg-primary/90 text-primary-foreground font-semibold">
                        <span>Start Assessment</span>
                        <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                      </Button>
                    </Link>
                  </CardFooter>
                </Card>
              ))}
            </div>
          )}
        </div>
      </main>

      <Footer />
    </div>
  )
}
