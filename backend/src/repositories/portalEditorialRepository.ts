import db from '../config/db';

export class PortalEditorialRepository {
  async getEditorialByProblemId(problemId: string) {
    const { rows: editorials } = await db.raw(
      `SELECT id, "problemId", title, content, approach, complexity, "codeExamples", "relatedTopics", "createdAt" 
       FROM editorials 
       WHERE "problemId" = ? AND "isPublished" = true`,
      [problemId]
    );

    if (editorials.length === 0) return null;
    const editorial = editorials[0];

    const { rows: problems } = await db.raw(
      `SELECT id, title, slug, difficulty FROM problems WHERE id = ?`,
      [problemId]
    );
    if (problems.length > 0) editorial.problem = problems[0];

    return editorial;
  }

  async getHintsByProblemId(problemId: string) {
    const { rows: editorials } = await db.raw(
      `SELECT id FROM editorials WHERE "problemId" = ? AND "isPublished" = true`,
      [problemId]
    );

    if (editorials.length === 0) return [];

    const { rows: hints } = await db.raw(
      `SELECT id, "orderIndex", penalty FROM hints WHERE "editorialId" = ? ORDER BY "orderIndex" ASC`,
      [editorials[0].id]
    );

    return hints;
  }

  async getHintById(hintId: string) {
    const { rows: hints } = await db.raw(`SELECT id, content, "orderIndex", penalty, "editorialId" FROM hints WHERE id = ?`, [hintId]);
    if (hints.length === 0) return null;
    const hint = hints[0];

    const { rows: editorials } = await db.raw(
      `SELECT "isPublished", "problemId" FROM editorials WHERE id = ?`,
      [hint.editorialId]
    );

    if (editorials.length > 0) {
      hint.editorial = editorials[0];
    }
    
    delete hint.editorialId;
    return hint;
  }
}

export default new PortalEditorialRepository();
