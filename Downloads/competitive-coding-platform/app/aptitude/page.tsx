"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { Navbar } from "@/components/ui/navbar"
import { Footer } from "@/components/ui/footer"
import { Button } from "@/components/ui/button"
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Brain, Clock, Award, ArrowRight, ShieldAlert, Sparkles, BookOpen } from "lucide-react"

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

export default function AptitudeListPage() {
  const [tests, setTests] = useState<AptitudeTest[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // Fetch tests from API or show demo test
    fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000"}/api/portal/aptitude/tests`)
      .then((res) => res.json())
      .then((res) => {
        if (res.success && res.data) {
          setTests(res.data)
        }
      })
      .catch(() => {
        // Fallback to sample test
      })
      .finally(() => setLoading(false))
  }, [])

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
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Internal Candidate Aptitude Assessment (Sample Test) */}
              <Card className="border border-border/60 hover:border-primary/50 transition-all duration-300 shadow-sm hover:shadow-md flex flex-col justify-between">
                <CardHeader>
                  <div className="flex items-start justify-between gap-4 mb-2">
                    <CardTitle className="text-lg font-bold text-foreground">
                      Internal Candidate Aptitude Assessment 2026
                    </CardTitle>
                    <Badge className="bg-primary/20 text-primary hover:bg-primary/30 border-0">
                      Private Assessment
                    </Badge>
                  </div>
                  <CardDescription className="text-sm text-muted-foreground line-clamp-2">
                    Comprehensive evaluation covering Quantitative Aptitude, Logical Series, Blood Relations, and Burning Ropes Brain Teasers.
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-3">
                  <div className="flex items-center gap-6 text-xs text-muted-foreground">
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-secondary" />
                      <span>45 Minutes</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Award className="w-4 h-4 text-primary" />
                      <span>50 Total Marks</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Brain className="w-4 h-4 text-emerald-500" />
                      <span>5 Questions</span>
                    </div>
                  </div>
                </CardContent>

                <CardFooter className="pt-2 border-t border-border/40">
                  <Link href="/aptitude/33835a51-cdcd-4efa-827c-888543bc62c5" className="w-full">
                    <Button className="w-full justify-between group">
                      <span>Start Assessment</span>
                      <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                    </Button>
                  </Link>
                </CardFooter>
              </Card>

              {/* Dynamic tests fetched from API */}
              {tests.map((test) => (
                <Card key={test.id} className="border border-border/60 hover:border-primary/50 transition-all duration-300 flex flex-col justify-between">
                  <CardHeader>
                    <div className="flex items-start justify-between gap-4 mb-2">
                      <CardTitle className="text-lg font-bold">{test.title}</CardTitle>
                      <Badge variant={test.isPublic ? "default" : "secondary"}>
                        {test.isPublic ? "Public" : "Private"}
                      </Badge>
                    </div>
                    <CardDescription className="text-sm line-clamp-2">{test.description}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="flex items-center gap-6 text-xs text-muted-foreground">
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-secondary" />
                        <span>{test.durationMinutes} Minutes</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Award className="w-4 h-4 text-primary" />
                        <span>{test.totalMarks} Marks</span>
                      </div>
                    </div>
                  </CardContent>
                  <CardFooter className="pt-2 border-t border-border/40">
                    <Link href={`/aptitude/${test.id}`} className="w-full">
                      <Button className="w-full justify-between group">
                        <span>Take Test</span>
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
