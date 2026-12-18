import db from '../config/db';

export class PortalUserRepository {
  async getPublicProfile(username: string) {
    const { rows: users } = await db.raw(
      `SELECT id, username, "firstName", "lastName", avatar, "createdAt" 
       FROM users WHERE username = ?`,
      [username]
    );

    if (users.length === 0) return null;
    const user = users[0];

    const { rows: subCount } = await db.raw(
      `SELECT COUNT(id) as count FROM submissions WHERE "userId" = ?`,
      [user.id]
    );
    const { rows: partCount } = await db.raw(
      `SELECT COUNT(id) as count FROM "contestParticipations" WHERE "userId" = ?`,
      [user.id]
    );

    const { rows: acceptedCount } = await db.raw(
      `SELECT COUNT(id) as count FROM submissions WHERE "userId" = ? AND status = 'ACCEPTED'`,
      [user.id]
    );

    const { rows: problemsSolved } = await db.raw(
      `SELECT DISTINCT "problemId" FROM submissions WHERE "userId" = ? AND status = 'ACCEPTED'`,
      [user.id]
    );

    const { rows: diffStats } = await db.raw(
      `SELECT p.difficulty, COUNT(DISTINCT s."problemId") as count
       FROM submissions s
       JOIN problems p ON s."problemId" = p.id
       WHERE s."userId" = ? AND s.status = 'ACCEPTED'
       GROUP BY p.difficulty`,
      [user.id]
    );

    const { rows: recentSubmissions } = await db.raw(
      `SELECT s.id, s.status, s.language, s."createdAt", p.title as "problemTitle", p.slug as "problemSlug", p.difficulty
       FROM submissions s
       JOIN problems p ON s."problemId" = p.id
       WHERE s."userId" = ?
       ORDER BY s."createdAt" DESC
       LIMIT 10`,
      [user.id]
    );

    const difficultyBreakdown: any = { EASY: 0, MEDIUM: 0, HARD: 0 };
    for (const stat of diffStats) {
      difficultyBreakdown[stat.difficulty] = parseInt(stat.count, 10);
    }

    return {
      username: user.username,
      firstName: user.firstName,
      lastName: user.lastName,
      avatar: user.avatar,
      memberSince: user.createdAt,
      statistics: {
        problemsSolved: problemsSolved.length,
        totalSubmissions: parseInt(subCount[0].count, 10),
        acceptedSubmissions: parseInt(acceptedCount[0].count, 10),
        contestsParticipated: parseInt(partCount[0].count, 10),
        easyProblems: difficultyBreakdown.EASY,
        mediumProblems: difficultyBreakdown.MEDIUM,
        hardProblems: difficultyBreakdown.HARD,
      },
      recentSubmissions: recentSubmissions.map((s: any) => ({
        problemTitle: s.problemTitle,
        problemSlug: s.problemSlug,
        difficulty: s.difficulty,
        status: s.status,
        language: s.language,
        createdAt: s.createdAt,
      })),
    };
  }

  async getGlobalLeaderboard({ page = 1, limit = 50, timeframe = 'ALL_TIME' }: any = {}) {
    const skip = (page - 1) * Math.min(limit, 100);
    const take = Math.min(limit, 100);

    let dateFilter = '';
    let bindings: any[] = [];

    if (timeframe === 'WEEKLY') {
      dateFilter = `AND s."createdAt" >= NOW() - INTERVAL '7 days'`;
    } else if (timeframe === 'MONTHLY') {
      dateFilter = `AND s."createdAt" >= NOW() - INTERVAL '30 days'`;
    }

    const { rows: acceptedSubmissions } = await db.raw(
      `SELECT DISTINCT s."userId", s."problemId", p.difficulty
       FROM submissions s
       JOIN problems p ON s."problemId" = p.id
       JOIN users u ON s."userId" = u.id
       WHERE s.status = 'ACCEPTED' AND u."isActive" = true AND u.role = 'USER' ${dateFilter}`,
      bindings
    );

    const userScoresMap = new Map();
    for (const sub of acceptedSubmissions) {
      const { userId, difficulty } = sub;
      if (!userScoresMap.has(userId)) {
        userScoresMap.set(userId, { userId, totalScore: 0, problemsSolved: 0 });
      }
      const entry = userScoresMap.get(userId);
      entry.problemsSolved += 1;
      if (difficulty === 'EASY') entry.totalScore += 100;
      else if (difficulty === 'MEDIUM') entry.totalScore += 200;
      else if (difficulty === 'HARD') entry.totalScore += 300;
    }

    const userIdsWithScores = Array.from(userScoresMap.keys());
    
    let usersWithDetails: any[] = [];
    if (userIdsWithScores.length > 0) {
      const placeholders = userIdsWithScores.map(() => '?').join(',');
      const { rows } = await db.raw(
        `SELECT id, username, "firstName", "lastName", avatar,
         (SELECT COUNT(id) FROM "contestParticipations" WHERE "userId" = u.id) as "contestParticipations"
         FROM users u
         WHERE id IN (${placeholders})`,
        userIdsWithScores
      );
      usersWithDetails = rows;
    }

    const userScores = usersWithDetails.map(user => {
      const scoreData = userScoresMap.get(user.id) || { totalScore: 0, problemsSolved: 0 };
      return {
        user: {
          id: user.id, username: user.username, firstName: user.firstName, lastName: user.lastName, avatar: user.avatar,
        },
        problemsSolved: scoreData.problemsSolved,
        totalScore: scoreData.totalScore,
        contestsParticipated: parseInt(user.contestParticipations, 10),
      };
    });

    userScores.sort((a, b) => b.totalScore - a.totalScore || b.problemsSolved - a.problemsSolved);

    const total = userScores.length;
    const paginatedScores = userScores.slice(skip, skip + take);

    const leaderboard = paginatedScores.map((entry, index) => ({
      rank: skip + index + 1,
      ...entry,
    }));

    return {
      leaderboard,
      pagination: { page, limit: take, total, totalPages: Math.ceil(total / take) },
    };
  }

  async getCurrentUserProfile(userId: string) {
    const { rows: users } = await db.raw(
      `SELECT u.id, u.username, u.email, u.phone, u."firstName", u."lastName", u.avatar, u.role, u."isActive", u."isVerified", u.provider, u."lastLoginAt", u."createdAt", u.gender, u."collegeId", c.name as "collegeName"
       FROM users u
       LEFT JOIN colleges c ON u."collegeId" = c.id
       WHERE u.id = ?`,
      [userId]
    );

    if (users.length === 0) return null;
    const user = users[0];

    const { rows: subCount } = await db.raw(`SELECT COUNT(id) as count FROM submissions WHERE "userId" = ?`, [userId]);
    const { rows: accCount } = await db.raw(`SELECT COUNT(id) as count FROM submissions WHERE "userId" = ? AND status = 'ACCEPTED'`, [userId]);
    const { rows: probSolved } = await db.raw(`SELECT DISTINCT "problemId" FROM submissions WHERE "userId" = ? AND status = 'ACCEPTED'`, [userId]);
    const { rows: contPart } = await db.raw(`SELECT COUNT(id) as count FROM "contestParticipations" WHERE "userId" = ?`, [userId]);

    const { rows: recentSubmissions } = await db.raw(
      `SELECT s.id, s.status, s.language, s."createdAt", p.title as problem_title, p.slug as problem_slug
       FROM submissions s
       JOIN problems p ON s."problemId" = p.id
       WHERE s."userId" = ?
       ORDER BY s."createdAt" DESC
       LIMIT 5`,
      [userId]
    );

    const totalSubmissions = parseInt(subCount[0].count, 10);
    const acceptedSubmissions = parseInt(accCount[0].count, 10);
    const problemsSolved = probSolved.length;
    const contestsParticipated = parseInt(contPart[0].count, 10);

    return {
      ...user,
      statistics: {
        totalSubmissions,
        acceptedSubmissions,
        problemsSolved,
        contestsParticipated,
        acceptanceRate: totalSubmissions > 0 ? Math.round((acceptedSubmissions / totalSubmissions) * 100 * 10) / 10 : 0,
      },
      recentSubmissions: recentSubmissions.map((s: any) => ({
        id: s.id, status: s.status, language: s.language, createdAt: s.createdAt,
        problem: { title: s.problem_title, slug: s.problem_slug }
      })),
    };
  }

  async updateProfile(userId: string, data: any) {
    const allowedFields = ['firstName', 'lastName', 'avatar'];
    const updateData: any = {};
    for (const field of allowedFields) {
      if (data[field] !== undefined) updateData[field] = data[field];
    }
    
    const keys = Object.keys(updateData);
    if (keys.length === 0) return await db.raw(`SELECT id, username, email, "firstName", "lastName", avatar FROM users WHERE id = ?`, [userId]).then(res => res.rows[0]);

    const setClause = keys.map(k => `"${k}" = ?`).join(', ');
    const values = [...Object.values(updateData), userId] as any[];

    const { rows } = await db.raw(`UPDATE users SET ${setClause} WHERE id = ? RETURNING id, username, email, "firstName", "lastName", avatar`, values);
    return rows[0];
  }

  async getActivityCalendar(userId: string, months = 12) {
    const startDate = new Date();
    startDate.setMonth(startDate.getMonth() - months);

    const { rows: submissions } = await db.raw(
      `SELECT "createdAt", status FROM submissions WHERE "userId" = ? AND "createdAt" >= ?`,
      [userId, startDate]
    );

    const activityMap: any = {};
    for (const s of submissions) {
      const dateKey = new Date(s.createdAt).toISOString().split('T')[0];
      if (!activityMap[dateKey]) activityMap[dateKey] = { total: 0, accepted: 0 };
      activityMap[dateKey].total++;
      if (s.status === 'ACCEPTED') activityMap[dateKey].accepted++;
    }

    return Object.entries(activityMap).map(([date, data]: any) => ({
      date,
      submissions: data.total,
      accepted: data.accepted,
    }));
  }

  async getUserRank(userId: string) {
    const { rows: tUsers } = await db.raw(`SELECT COUNT(id) as count FROM users WHERE "isActive" = true AND role = 'USER'`);
    const totalUsers = parseInt(tUsers[0].count, 10);

    if (totalUsers === 0) {
      return { globalRank: null, totalUsers: 0, score: 0, problemsSolved: 0, percentile: 0 };
    }

    const { rows: acceptedSubmissions } = await db.raw(
      `SELECT DISTINCT s."userId", s."problemId", p.difficulty
       FROM submissions s
       JOIN problems p ON s."problemId" = p.id
       JOIN users u ON s."userId" = u.id
       WHERE s.status = 'ACCEPTED' AND u."isActive" = true AND u.role = 'USER'`
    );

    const scoreMap = new Map();
    for (const sub of acceptedSubmissions) {
      const { userId: uid, difficulty } = sub;
      let entry = scoreMap.get(uid);
      if (!entry) {
        entry = { userId: uid, score: 0, problemsSolved: 0 };
        scoreMap.set(uid, entry);
      }
      entry.problemsSolved += 1;
      if (difficulty === 'EASY') entry.score += 100;
      else if (difficulty === 'MEDIUM') entry.score += 200;
      else if (difficulty === 'HARD') entry.score += 300;
    }

    const userScores = Array.from(scoreMap.values());
    userScores.sort((a, b) => b.score - a.score || b.problemsSolved - a.problemsSolved);

    let userIndex = userScores.findIndex(u => u.userId === userId);
    let userEntry = userIndex >= 0 ? userScores[userIndex] : null;

    if (userIndex < 0) {
      const { rows: activeUser } = await db.raw(`SELECT id FROM users WHERE id = ? AND "isActive" = true AND role = 'USER'`, [userId]);
      if (activeUser.length > 0) {
        userIndex = userScores.length;
        userEntry = { userId, score: 0, problemsSolved: 0 };
      }
    }

    const hasRank = userIndex >= 0;
    const globalRank = hasRank ? userIndex + 1 : null;
    const denominator = totalUsers || userScores.length || 1;
    const percentile = hasRank ? Math.round((1 - userIndex / denominator) * 100 * 10) / 10 : 0;

    return {
      globalRank,
      totalUsers,
      score: userEntry?.score || 0,
      problemsSolved: userEntry?.problemsSolved || 0,
      percentile,
    };
  }
}

export default new PortalUserRepository();
