import analytics from '../repositories/contestAnalyticsRepository';
import db from '../config/db';

type ServiceResult<T> = { success: true; data: T } | { success: false; error: string; code: string };

const MCQ_KINDS = ['APTITUDE', 'TECHNICAL'];

/** RFC-4180 escaping. Question text is full of commas and quotes. */
function csvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function csvRows(rows: unknown[][]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

function pct(part: number, whole: number): number {
  return whole > 0 ? Number(((part / whole) * 100).toFixed(1)) : 0;
}

export class ContestAnalyticsService {
  private async loadContest(idOrSlug: string) {
    // id::text so a slug in the URL cannot throw a uuid cast error.
    const { rows } = await db.raw(
      `SELECT id, title, slug, status, "startTime", "endTime" FROM contests
       WHERE id::text = ? OR slug = ? LIMIT 1`,
      [idOrSlug, idOrSlug]
    );
    return rows[0] || null;
  }

  /**
   * The full paper review: section -> topic -> question, plus coding problems.
   *
   * Topic rollups are derived from the question rows rather than queried
   * separately, so a topic total can never disagree with the questions listed
   * underneath it.
   */
  async getAnalysis(contestIdOrSlug: string): Promise<ServiceResult<any>> {
    const contest = await this.loadContest(contestIdOrSlug);
    if (!contest) return { success: false, error: 'Contest not found', code: 'NOT_FOUND' };

    const [sections, questions, problems] = await Promise.all([
      analytics.sectionSummary(contest.id),
      analytics.questionStats(contest.id),
      analytics.problemStats(contest.id),
    ]);

    const bySection = sections.map((s: any) => {
      const qs = questions.filter((q: any) => q.sectionId === s.sectionId);
      const ps = s.kind === 'CODING' ? problems : [];

      const topicMap = new Map<string, any>();
      for (const q of qs) {
        const t = topicMap.get(q.topic) ?? {
          topic: q.topic,
          questionCount: 0,
          servedTo: 0,
          answered: 0,
          correct: 0,
          wrong: 0,
        };
        t.questionCount += 1;
        t.servedTo += q.servedTo;
        t.answered += q.answered;
        t.correct += q.correct;
        t.wrong += q.wrong;
        topicMap.set(q.topic, t);
      }
      for (const p of ps) {
        const t = topicMap.get(p.topic) ?? {
          topic: p.topic,
          questionCount: 0,
          servedTo: 0,
          answered: 0,
          correct: 0,
          wrong: 0,
        };
        t.questionCount += 1;
        t.servedTo += p.attemptedBy;
        t.answered += p.attemptedBy;
        t.correct += p.solvedBy;
        t.wrong += Math.max(0, p.attemptedBy - p.solvedBy);
        topicMap.set(p.topic, t);
      }

      const topics = [...topicMap.values()]
        .map((t) => ({
          ...t,
          unanswered: Math.max(0, t.servedTo - t.answered),
          accuracy: pct(t.correct, t.servedTo),
        }))
        // Weakest first: the point of the report is to find what to teach.
        .sort((a, b) => a.accuracy - b.accuracy);

      return {
        ...s,
        avgScore: Number(s.avgScore),
        completionRate: pct(s.studentsFinished, s.studentsEntered),
        topics,
        questions: MCQ_KINDS.includes(s.kind) ? qs : [],
        problems: ps,
      };
    });

    return {
      success: true,
      data: {
        contest,
        sections: bySection,
        // Cross-section topic view, so "SQL" can be compared wherever it appears.
        weakestTopics: bySection
          .flatMap((s: any) => s.topics.map((t: any) => ({ ...t, section: s.kind })))
          .sort((a: any, b: any) => a.accuracy - b.accuracy)
          .slice(0, 10),
      },
    };
  }

  /** Per-student rows: total, per section, per topic. */
  async getStudentBreakdown(contestIdOrSlug: string): Promise<ServiceResult<any>> {
    const contest = await this.loadContest(contestIdOrSlug);
    if (!contest) return { success: false, error: 'Contest not found', code: 'NOT_FOUND' };

    const { students, sectionScores, topicScores, problemScores } = await analytics.studentBreakdown(
      contest.id
    );

    const rows = students.map((u: any, i: number) => {
      const sections = sectionScores.filter((s: any) => s.userId === u.userId);
      const topics = topicScores.filter((t: any) => t.userId === u.userId);
      const problems = problemScores.filter((p: any) => p.userId === u.userId);

      return {
        rank: i + 1,
        userId: u.userId,
        uid: u.uid || u.username,
        name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username,
        email: u.email,
        codingScore: Number(u.codingScore),
        mcqScore: Number(u.mcqScore),
        totalScore: Number(u.totalScore),
        isDisqualified: u.isDisqualified,
        sections: sections.map((s: any) => ({
          kind: s.kind,
          title: s.title,
          score: Number(s.score),
          status: s.status,
          correct: s.correctAnswers,
          wrong: s.wrongAnswers,
          unanswered: s.unanswered,
          totalQuestions: s.totalQuestions,
          accuracy: pct(s.correctAnswers, s.totalQuestions),
        })),
        topics: topics.map((t: any) => ({
          section: t.sectionKind,
          topic: t.topic,
          answered: t.answered,
          correct: t.correct,
          marks: Number(t.marks),
          accuracy: pct(t.correct, t.answered),
        })),
        problems: problems.map((p: any) => ({
          problemId: p.problemId,
          title: p.title,
          topic: p.topic,
          solved: p.solved,
          attempts: p.attempts,
          points: p.solved ? Number(p.points) : 0,
        })),
      };
    });

    return { success: true, data: { contest, students: rows } };
  }

  /**
   * Result export.
   *
   * Deliberately NOT the old coding-only sheet: columns are generated from the
   * sections and topics this contest actually has, so an aptitude+technical
   * paper exports its marks instead of silently reporting the coding score as
   * the total.
   */
  async exportCsv(contestIdOrSlug: string): Promise<ServiceResult<{ filename: string; csv: string }>> {
    const breakdown = await this.getStudentBreakdown(contestIdOrSlug);
    if (!breakdown.success) return breakdown;
    const { contest, students } = breakdown.data;

    const analysis = await this.getAnalysis(contest.id);
    if (!analysis.success) return analysis;

    const sectionKinds: string[] = analysis.data.sections.map((s: any) => s.kind);
    // Column order is fixed up front from the whole cohort, so every row lines
    // up even when a student skipped a section or a topic entirely.
    const topicKeys: string[] = [
      ...new Set<string>(
        analysis.data.sections.flatMap((s: any) =>
          s.topics.map((t: any) => `${s.kind}|${t.topic}` as string)
        )
      ),
    ];

    const header = [
      'Rank',
      'UID',
      'Name',
      'Email',
      'Total Marks',
      'Coding Marks',
      'MCQ Marks',
      ...sectionKinds.flatMap((k) => [`${k} Score`, `${k} Correct`, `${k} Wrong`, `${k} Unanswered`]),
      ...topicKeys.map((k) => `${k.replace('|', ' - ')} (correct/answered)`),
      'Disqualified',
    ];

    const body = students.map((st: any) => {
      const sectionCells = sectionKinds.flatMap((k) => {
        const s = st.sections.find((x: any) => x.kind === k);
        return s ? [s.score, s.correct, s.wrong, s.unanswered] : ['', '', '', ''];
      });
      const topicCells = topicKeys.map((key) => {
        const [kind, topic] = key.split('|');
        const t = st.topics.find((x: any) => x.section === kind && x.topic === topic);
        return t ? `${t.correct}/${t.answered}` : '';
      });
      return [
        st.rank,
        st.uid,
        st.name,
        st.email,
        st.totalScore,
        st.codingScore,
        st.mcqScore,
        ...sectionCells,
        ...topicCells,
        st.isDisqualified ? 'YES' : '',
      ];
    });

    // A second block in the same file: the question-wise review. Two sheets
    // would need xlsx; a labelled block keeps it one plain CSV.
    const questionBlock: unknown[][] = [
      [],
      ['QUESTION-WISE ANALYSIS'],
      ['Section', 'Topic', 'Question', 'Difficulty', 'Marks', 'Served To', 'Answered', 'Correct', 'Wrong', 'Unanswered', 'Accuracy %'],
    ];
    for (const s of analysis.data.sections) {
      for (const q of s.questions) {
        questionBlock.push([
          s.kind,
          q.topic,
          q.title || q.questionText,
          q.difficulty,
          q.marks,
          q.servedTo,
          q.answered,
          q.correct,
          q.wrong,
          q.unanswered,
          q.accuracy,
        ]);
      }
      for (const p of s.problems) {
        questionBlock.push([
          s.kind,
          p.topic,
          p.title,
          p.difficulty,
          p.points,
          p.attemptedBy,
          p.attemptedBy,
          p.solvedBy,
          Math.max(0, p.attemptedBy - p.solvedBy),
          0,
          p.solveRate,
        ]);
      }
    }

    const csv = csvRows([header, ...body, ...questionBlock]);
    return {
      success: true,
      data: { filename: `${contest.slug}-results.csv`, csv },
    };
  }
}

export const contestAnalyticsService = new ContestAnalyticsService();
