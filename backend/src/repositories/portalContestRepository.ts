import db from '../config/db';

export class PortalContestRepository {
  async findPublicContests(filters: any = {}, userId: string | null = null) {
    const { page = 1, limit = 20, status, type, search, sortBy = 'startTime', sortOrder = 'desc' } = filters;

    let whereClauses = [`"isPublic" = true`, `type <> 'PRIVATE'`, `status NOT IN ('DRAFT', 'CANCELLED')`];
    let bindings: any[] = [];

    if (status) { whereClauses.push(`status = ?`); bindings.push(status); }
    if (type) { whereClauses.push(`type = ?`); bindings.push(type); }
    if (search) {
      whereClauses.push(`(title ILIKE ? OR description ILIKE ?)`);
      const searchParam = `%${search}%`;
      bindings.push(searchParam, searchParam);
    }

    const whereString = `WHERE ${whereClauses.join(' AND ')}`;
    const skip = (page - 1) * Math.min(limit, 100);
    const take = Math.min(limit, 100);

    const allowedSortColumns = ['createdAt', 'startTime', 'endTime', 'title'];
    const safeSortBy = allowedSortColumns.includes(sortBy) ? `"${sortBy}"` : '"startTime"';
    const safeSortOrder = sortOrder.toLowerCase() === 'asc' ? 'ASC' : 'DESC';

    const { rows: contests } = await db.raw(
      `SELECT id, title, slug, description, "startTime", "endTime", duration, type, status, "maxParticipants", "registrationDeadline", "createdAt"
       FROM contests
       ${whereString}
       ORDER BY ${safeSortBy} ${safeSortOrder}
       LIMIT ? OFFSET ?`,
      [...bindings, take, skip]
    );

    const { rows: countResult } = await db.raw(`SELECT COUNT(id) as total FROM contests ${whereString}`, bindings);
    const total = parseInt(countResult[0].total, 10);

    // Which of these contests the signed-in user is registered for (one query).
    let registeredSet = new Set<string>();
    if (userId && contests.length > 0) {
      const ids = contests.map((c: any) => c.id);
      const placeholders = ids.map(() => '?').join(',');
      const { rows: regRows } = await db.raw(
        `SELECT "contestId" FROM "contestParticipations" WHERE "userId" = ? AND "contestId" IN (${placeholders})`,
        [userId, ...ids]
      );
      registeredSet = new Set(regRows.map((r: any) => r.contestId));
    }

    const contestsFormatted = await Promise.all(contests.map(async (c: any) => {
      const { rows: pCount } = await db.raw(`SELECT COUNT(id) as count FROM "contestParticipations" WHERE "contestId" = ?`, [c.id]);
      const { rows: probCount } = await db.raw(`SELECT COUNT(id) as count FROM "contestProblems" WHERE "contestId" = ?`, [c.id]);
      return {
        ...c,
        participantCount: parseInt(pCount[0].count, 10),
        problemCount: parseInt(probCount[0].count, 10),
        isRegistered: registeredSet.has(c.id),
      };
    }));

    return {
      contests: contestsFormatted,
      pagination: { page, limit: take, total, totalPages: Math.ceil(total / take) },
    };
  }

  async findPublicContestBySlug(slugOrId: string, userId: string | null = null) {
    // Resolve by slug OR id so a contest is shareable by either — a link like
    // /contests/<uuid> works the same as /contests/<slug>.
    const { rows: contests } = await db.raw(
      `SELECT * FROM contests
       WHERE (slug = ? OR id::text = ?) AND "isPublic" = true
         AND type <> 'PRIVATE'
         AND status NOT IN ('DRAFT', 'CANCELLED')`,
      [slugOrId, slugOrId]
    );
    if (contests.length === 0) return null;
    const contest = contests[0];

    const { rows: pCount } = await db.raw(`SELECT COUNT(id) as count FROM "contestParticipations" WHERE "contestId" = ?`, [contest.id]);
    const { rows: probCount } = await db.raw(`SELECT COUNT(id) as count FROM "contestProblems" WHERE "contestId" = ?`, [contest.id]);
    contest.participantCount = parseInt(pCount[0].count, 10);
    contest.problemCount = parseInt(probCount[0].count, 10);

    let isRegistered = false;
    let userParticipation = null;
    if (userId) {
      const { rows: participations } = await db.raw(
        `SELECT * FROM "contestParticipations" WHERE "contestId" = ? AND "userId" = ?`,
        [contest.id, userId]
      );
      if (participations.length > 0) {
        userParticipation = participations[0];
        isRegistered = true;
      }
    }

    // Problem visibility policy (prevents leaking a live contest's problems):
    //   • DURING the contest → only registered participants see the problems.
    //   • AFTER it ends       → everyone can review them.
    //   • BEFORE it starts    → nobody sees problem names (just the count),
    //                           even registered users.
    let problems = [];
    const contestStarted = new Date(contest.startTime).getTime() <= Date.now();
    const contestEnded = contest.status === 'ENDED';

    if ((isRegistered && contestStarted) || contestEnded) {
      const { rows: cpRows } = await db.raw(
        `SELECT cp.*, p.title, p.slug, p.difficulty, p."timeLimit", p."memoryLimit"
         FROM "contestProblems" cp
         JOIN problems p ON cp."problemId" = p.id
         WHERE cp."contestId" = ?
         ORDER BY cp."orderIndex" ASC`,
        [contest.id]
      );

      problems = await Promise.all(cpRows.map(async (cp: any) => {
        const { rows: distinctSolvers } = await db.raw(
          `SELECT COUNT(DISTINCT "userId") as count FROM submissions WHERE "problemId" = ? AND "contestId" = ? AND status = 'ACCEPTED'`,
          [cp.problemId, contest.id]
        );
        return {
          problemId: cp.problemId,
          title: cp.title,
          slug: cp.slug,
          difficulty: cp.difficulty,
          points: cp.points,
          bonusPoints: cp.bonusPoints,
          orderIndex: cp.orderIndex,
          timeLimit: cp.timeLimit,
          memoryLimit: cp.memoryLimit,
          solvedCount: parseInt(distinctSolvers[0].count, 10),
        };
      }));
    }

    return {
      id: contest.id,
      title: contest.title,
      slug: contest.slug,
      description: contest.description,
      startTime: contest.startTime,
      endTime: contest.endTime,
      duration: contest.duration,
      type: contest.type,
      status: contest.status,
      rules: contest.rules,
      prizes: contest.prizes,
      maxParticipants: contest.maxParticipants,
      registrationDeadline: contest.registrationDeadline,
      participantCount: contest.participantCount,
      problemCount: contest.problemCount,
      problems,
      isRegistered,
      isFinished: userParticipation?.isFinished || false,
      userRank: userParticipation?.rank || null,
      userScore: userParticipation?.score || 0,
    };
  }

  async registerForContest(contestId: string, userId: string) {
    return await db.transaction(async (trx) => {
      // Read without a lock first: the only thing needing serialization is the
      // participant cap, and taking FOR UPDATE unconditionally makes every
      // registration queue behind the same contest row. A drive opening to
      // 2000 students is exactly the moment that bites.
      const { rows: peek } = await trx.raw(
        `SELECT "maxParticipants" FROM contests WHERE id = ?`,
        [contestId]
      );
      if (peek.length === 0) throw new Error('Contest not found');
      const capped = peek[0].maxParticipants != null;

      const { rows: contests } = await trx.raw(
        `SELECT title, "startTime", "endTime", status, type, "isPublic", "registrationDeadline", "maxParticipants"
         FROM contests WHERE id = ?${capped ? ' FOR UPDATE' : ''}`,
        [contestId]
      );
      if (contests.length === 0) throw new Error('Contest not found');

      const contest = contests[0];
      const now = new Date();
      if (!contest.isPublic || contest.type === 'PRIVATE') {
        const error: any = new Error('Contest is not open for public registration');
        error.code = 'CONTEST_NOT_OPEN';
        throw error;
      }
      // Mirrors contestService.registerUser: late entry stays open while the
      // contest is running, because a student without a participation row
      // cannot sit any section. Only an explicit registrationDeadline, or the
      // contest actually finishing, closes it.
      if (
        contest.status === 'DRAFT' ||
        contest.status === 'ENDED' ||
        contest.status === 'CANCELLED' ||
        now >= new Date(contest.endTime) ||
        (contest.registrationDeadline && now >= new Date(contest.registrationDeadline))
      ) {
        const error: any = new Error('Contest registration is closed');
        error.code = 'REGISTRATION_CLOSED';
        throw error;
      }

      if (capped) {
        const { rows: counts } = await trx.raw(
          `SELECT COUNT(id)::int AS count FROM "contestParticipations" WHERE "contestId" = ?`,
          [contestId]
        );
        const { rows: already } = await trx.raw(
          `SELECT 1 FROM "contestParticipations" WHERE "contestId" = ? AND "userId" = ? LIMIT 1`,
          [contestId, userId]
        );
        // An existing registrant is not a new seat, so it must not be refused
        // when the contest is full.
        if (already.length === 0 && Number(counts[0]?.count || 0) >= Number(contest.maxParticipants)) {
          const error: any = new Error('Contest is full');
          error.code = 'CONTEST_FULL';
          throw error;
        }
      }

      // Idempotent by the (contestId, userId) unique index rather than a
      // read-then-write, which races: two requests can both see "not
      // registered" and one then fails on the constraint. A double-click or a
      // retry now returns the existing row instead of a 500.
      const { rows } = await trx.raw(
        `INSERT INTO "contestParticipations" ("contestId", "userId", "registeredAt")
         VALUES (?, ?, NOW())
         ON CONFLICT ("contestId", "userId") DO UPDATE SET "contestId" = EXCLUDED."contestId"
         RETURNING *, (xmax <> 0) AS "alreadyRegistered"`,
        [contestId, userId]
      );
      return { ...rows[0], contest };
    });
  }

  async finishParticipation(contestId: string, userId: string) {
    const { rowCount } = await db.raw(
      `UPDATE "contestParticipations" SET "isFinished" = true, "lastSubmissionAt" = NOW() WHERE "contestId" = ? AND "userId" = ?`,
      [contestId, userId]
    );
    return rowCount > 0;
  }

  async isUserRegistered(contestId: string, userId: string) {
    const { rows } = await db.raw(`SELECT id FROM "contestParticipations" WHERE "contestId" = ? AND "userId" = ?`, [contestId, userId]);
    return rows.length > 0;
  }

  async unregisterFromContest(contestId: string, userId: string) {
    const { rows } = await db.raw(
      `DELETE FROM "contestParticipations" WHERE "contestId" = ? AND "userId" = ? RETURNING *`,
      [contestId, userId]
    );
    return rows[0];
  }

  async getContestLeaderboard(contestId: string, { page = 1, limit = 100 }: any = {}) {
    const skip = (page - 1) * Math.min(limit, 200);
    const take = Math.min(limit, 200);

    const { rows: participants } = await db.raw(
      `SELECT cp.*, u.username, u."firstName", u."lastName", u.avatar
       FROM "contestParticipations" cp
       JOIN users u ON cp."userId" = u.id
       WHERE cp."contestId" = ? AND cp."isDisqualified" = false
       ORDER BY cp.score DESC, cp.penalty ASC, cp."lastSubmissionAt" ASC
       LIMIT ? OFFSET ?`,
      [contestId, take, skip]
    );

    const { rows: countResult } = await db.raw(
      `SELECT COUNT(id) as total FROM "contestParticipations" WHERE "contestId" = ? AND "isDisqualified" = false`,
      [contestId]
    );
    const total = parseInt(countResult[0].total, 10);

    const leaderboard = participants.map((p: any, index: number) => ({
      rank: skip + index + 1,
      user: { id: p.userId, username: p.username, firstName: p.firstName, lastName: p.lastName, avatar: p.avatar },
      score: p.score,
      penalty: p.penalty,
      problemsSolved: 0,
      lastSubmissionAt: p.lastSubmissionAt,
    }));

    const userIds = leaderboard.map((e: any) => e.user.id);
    if (userIds.length > 0) {
      const placeholders = userIds.map(() => '?').join(',');
      const { rows: solvedCounts } = await db.raw(
        `SELECT "userId", COUNT(DISTINCT "problemId") as count
         FROM submissions
         WHERE "contestId" = ? AND status = 'ACCEPTED' AND "userId" IN (${placeholders})
         GROUP BY "userId"`,
        [contestId, ...userIds]
      );
      
      const countMap = new Map();
      solvedCounts.forEach((r: any) => countMap.set(r.userId, parseInt(r.count, 10)));
      
      for (const entry of leaderboard) {
        entry.problemsSolved = countMap.get(entry.user.id) || 0;
      }
    }

    return {
      leaderboard,
      pagination: { page, limit: take, total, totalPages: Math.ceil(total / take) },
    };
  }

  async getUpcomingContests(limit = 5, userId: string | null = null) {
    const { rows } = await db.raw(
      `SELECT id, title, slug, "startTime", duration, type
       FROM contests
       WHERE "isPublic" = true AND status = 'SCHEDULED' AND "startTime" > NOW()
       ORDER BY "startTime" ASC
       LIMIT ?`,
      [limit]
    );
    for (const c of rows) {
      const { rows: pCount } = await db.raw(`SELECT COUNT(id) as count FROM "contestParticipations" WHERE "contestId" = ?`, [c.id]);
      c._count = { participants: parseInt(pCount[0].count, 10) };
      c.isRegistered = userId ? await this.isUserRegistered(c.id, userId) : false;
    }
    return rows;
  }

  async getRunningContests(userId: string | null = null) {
    const { rows } = await db.raw(
      `SELECT id, title, slug, "startTime", "endTime", duration, type
       FROM contests
       WHERE "isPublic" = true AND status = 'RUNNING'
       ORDER BY "endTime" ASC`
    );
    for (const c of rows) {
      const { rows: pCount } = await db.raw(`SELECT COUNT(id) as count FROM "contestParticipations" WHERE "contestId" = ?`, [c.id]);
      const { rows: probCount } = await db.raw(`SELECT COUNT(id) as count FROM "contestProblems" WHERE "contestId" = ?`, [c.id]);
      c._count = { participants: parseInt(pCount[0].count, 10), problems: parseInt(probCount[0].count, 10) };
      c.isRegistered = userId ? await this.isUserRegistered(c.id, userId) : false;
    }
    return rows;
  }

  async getUserContests(userId: string, { page = 1, limit = 20 }: any = {}) {
    const skip = (page - 1) * limit;

    const { rows: participations } = await db.raw(
      `SELECT cp.*, c.title, c.slug, c."startTime", c."endTime", c.status, c.type
       FROM "contestParticipations" cp
       JOIN contests c ON cp."contestId" = c.id
       WHERE cp."userId" = ?
       ORDER BY cp."registeredAt" DESC
       LIMIT ? OFFSET ?`,
      [userId, limit, skip]
    );

    const { rows: countResult } = await db.raw(`SELECT COUNT(id) as total FROM "contestParticipations" WHERE "userId" = ?`, [userId]);
    const total = parseInt(countResult[0].total, 10);

    const contests = participations.map((p: any) => ({
      id: p.contestId, title: p.title, slug: p.slug, startTime: p.startTime, endTime: p.endTime, status: p.status, type: p.type,
      rank: p.rank,
      score: p.score,
      registeredAt: p.registeredAt,
    }));

    return {
      contests,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async updateParticipantScore(contestId: string, userId: string, data: any) {
    const { rows } = await db.raw(
      `UPDATE "contestParticipations"
       SET score = ?, penalty = ?, "lastSubmissionAt" = ?
       WHERE "contestId" = ? AND "userId" = ? RETURNING *`,
      [data.score, data.penalty, data.lastSubmissionAt || new Date(), contestId, userId]
    );
    return rows[0];
  }
}

export default new PortalContestRepository();
