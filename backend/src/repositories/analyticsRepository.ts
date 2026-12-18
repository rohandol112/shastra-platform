import db from '../config/db';

export class AnalyticsRepository {
  async getDashboardStats() {
    const [{ rows: uRows }] = await Promise.all([db.raw(`SELECT COUNT(id) as count FROM users`)]);
    const [{ rows: auRows }] = await Promise.all([db.raw(`SELECT COUNT(id) as count FROM users WHERE "isActive" = true`)]);
    
    const [{ rows: pRows }] = await Promise.all([db.raw(`SELECT COUNT(id) as count FROM problems`)]);
    const [{ rows: ppRows }] = await Promise.all([db.raw(`SELECT COUNT(id) as count FROM problems WHERE "isPublic" = true`)]);

    const [{ rows: cRows }] = await Promise.all([db.raw(`SELECT COUNT(id) as count FROM contests`)]);
    const [{ rows: acRows }] = await Promise.all([db.raw(`SELECT COUNT(id) as count FROM contests WHERE status = 'RUNNING'`)]);

    const [{ rows: sRows }] = await Promise.all([db.raw(`SELECT COUNT(id) as count FROM submissions`)]);
    const [{ rows: tsRows }] = await Promise.all([db.raw(`SELECT COUNT(id) as count FROM submissions WHERE "createdAt" >= CURRENT_DATE`)]);

    const { rows: recentUsers } = await db.raw(`SELECT id, email, username, "firstName", "lastName", "createdAt" FROM users ORDER BY "createdAt" DESC LIMIT 5`);

    const { rows: popularProblems } = await db.raw(`
      SELECT p.id, p.title, p.slug, p.difficulty, COUNT(s.id) as submissions
      FROM problems p
      LEFT JOIN submissions s ON p.id = s."problemId"
      GROUP BY p.id
      ORDER BY submissions DESC
      LIMIT 5
    `);

    const { rows: upcomingContests } = await db.raw(`
      SELECT id, title, slug, "startTime", "endTime", duration
      FROM contests
      WHERE "startTime" >= NOW()
      ORDER BY "startTime" ASC
      LIMIT 5
    `);

    return {
      users: { total: parseInt(uRows[0].count, 10), active: parseInt(auRows[0].count, 10) },
      problems: { total: parseInt(pRows[0].count, 10), published: parseInt(ppRows[0].count, 10) },
      contests: { total: parseInt(cRows[0].count, 10), active: parseInt(acRows[0].count, 10) },
      submissions: { total: parseInt(sRows[0].count, 10), today: parseInt(tsRows[0].count, 10) },
      recentUsers,
      popularProblems: popularProblems.map((p: any) => ({ ...p, _count: { submissions: parseInt(p.submissions, 10) } })),
      upcomingContests
    };
  }

  async getSubmissionStats({ startDate, endDate }: any = {}) {
    let whereClauses = [];
    let bindings = [];

    if (startDate) { whereClauses.push(`"createdAt" >= ?`); bindings.push(new Date(startDate)); }
    if (endDate) { whereClauses.push(`"createdAt" <= ?`); bindings.push(new Date(endDate)); }
    const whereStr = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const { rows: totalRows } = await db.raw(`SELECT COUNT(id) as count FROM submissions ${whereStr}`, bindings);
    const { rows: statusDistribution } = await db.raw(`SELECT status, COUNT(id) as count FROM submissions ${whereStr} GROUP BY status`, bindings);
    const { rows: languageDistribution } = await db.raw(`SELECT language, COUNT(id) as count FROM submissions ${whereStr} GROUP BY language`, bindings);

    const byStatus: any = {};
    for (const row of statusDistribution) byStatus[row.status] = parseInt(row.count, 10);

    const byLanguage: any = {};
    for (const row of languageDistribution) byLanguage[row.language] = parseInt(row.count, 10);

    return {
      total: parseInt(totalRows[0].count, 10),
      byStatus,
      byLanguage
    };
  }

  async getProblemStats() {
    const { rows: difficultyDistribution } = await db.raw(`SELECT difficulty, COUNT(id) as count FROM problems GROUP BY difficulty`);
    const { rows: problemsWithTags } = await db.raw(`SELECT tags FROM problems WHERE array_length(tags, 1) > 0`);

    const byDifficulty: any = {};
    for (const row of difficultyDistribution) byDifficulty[row.difficulty] = parseInt(row.count, 10);

    const tagCounts: any = {};
    for (const row of problemsWithTags) {
      const tags = row.tags || [];
      for (const tag of tags) {
        tagCounts[tag] = (tagCounts[tag] || 0) + 1;
      }
    }

    return {
      byDifficulty,
      byTags: tagCounts
    };
  }
}

export default new AnalyticsRepository();
