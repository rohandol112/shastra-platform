import type { Context } from 'hono';
import { contestSectionService } from '../services/contestSectionService';
import { extractPdfText } from '../services/pdfText';

/**
 * Reads an upload in whichever shape it arrived.
 *
 * Question banks turn up as .txt, .aiken, .csv, .json and .pdf, so the body may
 * be JSON, raw text, or PDF bytes. PDFs are converted to text here and then go
 * down exactly the same parsing path as a pasted bank.
 */
async function readUpload(c: Context): Promise<{ payload: unknown; format: 'json' | 'csv' | 'text' }> {
  const contentType = c.req.header('content-type') || '';

  if (contentType.includes('application/pdf')) {
    const buffer = await c.req.arrayBuffer();
    const text = await extractPdfText(new Uint8Array(buffer));
    return { payload: text, format: 'text' };
  }

  if (contentType.includes('text/')) {
    return { payload: await c.req.text(), format: 'csv' };
  }

  const body: any = await c.req.json().catch(() => null);
  if (body && typeof body.csv === 'string') return { payload: body.csv, format: 'csv' };
  if (body && typeof body.text === 'string') return { payload: body.text, format: 'text' };
  return { payload: body?.questions ?? body, format: 'json' };
}

const statusFor = (code?: string) => (code === 'NOT_FOUND' ? 404 : 400);

/**
 * The web client surfaces `message` and falls back to a bare status string when
 * it is absent, so mirror `error` into it — otherwise a precise validation
 * message reaches the admin as "Request failed with status 400".
 */
function fail(c: Context, result: { error: string; code: string }) {
  return c.json({ ...result, message: result.error }, statusFor(result.code));
}

export async function adminListSections(c: Context) {
  const contestId = c.req.param('id') || '';
  // Staff-only route, so the answer key is safe to include for the builder.
  const result = await contestSectionService.listSections(contestId, { includeAnswers: true });
  if (!result.success) return fail(c, result);
  return c.json(result);
}

export async function adminConfigureSections(c: Context) {
  const contestId = c.req.param('id') || '';
  const body = await c.req.json().catch(() => ({}));
  const result = await contestSectionService.configureSections(
    contestId,
    Array.isArray(body) ? body : body?.sections,
    Array.isArray(body) ? undefined : body?.assessmentMode,
  );
  if (!result.success) return fail(c, result);
  return c.json(result);
}

export async function adminSetSectionProblems(c: Context) {
  const contestId = c.req.param('id') || '';
  const kind = (c.req.param('kind') || '').toUpperCase();
  const body = await c.req.json().catch(() => ({}));
  const result = await contestSectionService.setProblems(contestId, kind, body?.problems ?? body);
  if (!result.success) return fail(c, result);
  return c.json(result);
}

export async function adminSetSectionQuestions(c: Context) {
  const contestId = c.req.param('id') || '';
  const kind = (c.req.param('kind') || '').toUpperCase();
  const body = await c.req.json().catch(() => ({}));
  const result = await contestSectionService.setQuestions(contestId, kind, body?.questions ?? body);
  if (!result.success) return fail(c, result);
  return c.json(result);
}

/**
 * Backs both "write one question" and "bulk upload" — a single written question
 * is just an import of length one, so they share a path rather than diverging.
 * Accepts a JSON array/object body, or raw CSV text with Content-Type text/csv.
 */
export async function adminImportSectionQuestions(c: Context) {
  const contestId = c.req.param('id') || '';
  const kind = (c.req.param('kind') || '').toUpperCase();
  const user = c.get('user');
  const append = c.req.query('append') === 'true';
  // ?limit=10 draws 10 questions at random from the upload instead of importing
  // all of it, so one bank file can feed several contests without repeating.
  const rawLimit = c.req.query('limit');
  const limit = rawLimit == null || rawLimit === '' ? undefined : Number(rawLimit);

  let upload;
  try {
    upload = await readUpload(c);
  } catch (err: any) {
    return fail(c, { error: err.message || 'Could not read that upload', code: 'INVALID_INPUT' });
  }

  const result = await contestSectionService.bulkImportQuestions(contestId, kind, upload.payload, {
    format: upload.format,
    createdBy: user?.id,
    append,
    limit,
  });
  if (!result.success) return fail(c, result);
  return c.json(result, 201);
}

/** Validates an upload without writing, so the UI can show errors before saving. */
export async function adminPreviewSectionImport(c: Context) {
  const kind = (c.req.param('kind') || '').toUpperCase();

  let upload;
  try {
    upload = await readUpload(c);
  } catch (err: any) {
    return fail(c, { error: err.message || 'Could not read that upload', code: 'INVALID_INPUT' });
  }

  const result = await contestSectionService.previewBulkImport(kind, upload.payload, upload.format);
  if (!result.success) return fail(c, result);
  // A PDF is unreadable until it is extracted, so hand the extracted text back:
  // the client stages that instead of the binary, and the admin can eyeball it.
  if (upload.format === 'text' && typeof upload.payload === 'string') {
    return c.json({ ...result, data: { ...result.data, extractedText: upload.payload } });
  }
  return c.json(result);
}
