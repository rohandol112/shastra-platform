import axios from 'axios';
import * as cheerio from 'cheerio';
import { type NormalizedProblem } from '../../validations/importValidation';

export async function fetchCodeforces(ref: string): Promise<NormalizedProblem> {
  // Parse ref, e.g., "1850A" -> contestId: 1850, index: A
  const match = ref.trim().match(/^(\d+)([a-zA-Z\d]+)$/);
  if (!match) {
    throw new Error(`Invalid Codeforces reference: ${ref}. Expected format like 1850A`);
  }
  const contestId = match[1];
  const index = match[2].toUpperCase();

  // 1. Fetch metadata from API
  let title = `Codeforces ${contestId}${index}`;
  let tags: string[] = [];
  let difficulty: 'EASY' | 'MEDIUM' | 'HARD' = 'MEDIUM';

  try {
    const apiRes = await axios.get(`https://codeforces.com/api/problemset.problem.status?contestId=${contestId}&from=1&count=1`, { timeout: 10_000 });
    if (apiRes.data.status === 'OK' && apiRes.data.result.length > 0) {
      const problemData = apiRes.data.result[0].problem;
      if (problemData.name) title = problemData.name;
      if (problemData.tags) tags = problemData.tags.slice(0, 10);
      
      // Map rating to difficulty
      if (problemData.rating) {
        if (problemData.rating < 1200) difficulty = 'EASY';
        else if (problemData.rating < 2000) difficulty = 'MEDIUM';
        else difficulty = 'HARD';
      }
    }
  } catch (err) {
    // Non-fatal, just means we can't get tags/exact title from API.
  }

  // 2. Scrape HTML for statement and limits
  const problemUrl = `https://codeforces.com/problemset/problem/${contestId}/${index}`;
  const response = await axios.get(problemUrl, { timeout: 15_000 });
  const html = response.data;
  const $ = cheerio.load(html);

  const statementDiv = $('.problem-statement');
  if (!statementDiv.length) {
    throw new Error(`Could not find problem statement on Codeforces for ${ref}`);
  }

  // Time and memory limits
  let timeLimitMs = 1000;
  let memoryLimitKb = 262144;
  
  const timeLimitText = $('.time-limit').text();
  if (timeLimitText.includes('second')) {
    const num = parseFloat(timeLimitText.replace(/[^\d.]/g, ''));
    if (!isNaN(num)) timeLimitMs = Math.round(num * 1000);
  }

  const memoryLimitText = $('.memory-limit').text();
  if (memoryLimitText.includes('megabyte')) {
    const num = parseInt(memoryLimitText.replace(/[^\d]/g, ''), 10);
    if (!isNaN(num)) memoryLimitKb = num * 1024;
  }

  // Extract sections
  const headerHtml = statementDiv.find('.header').html() || '';
  const inputHtml = statementDiv.find('.input-specification').html() || '';
  const outputHtml = statementDiv.find('.output-specification').html() || '';
  const noteHtml = statementDiv.find('.note').html() || '';

  // Extract core statement by taking all children that are NOT the specific sections
  // Codeforces usually puts the statement in top-level text nodes and p tags inside .problem-statement
  const statementNodes = statementDiv.contents().filter(function() {
    const el = $(this);
    if (el.hasClass('header') || el.hasClass('input-specification') || 
        el.hasClass('output-specification') || el.hasClass('sample-tests') || 
        el.hasClass('note')) {
      return false;
    }
    return true;
  });
  
  const bodyHtml = $('<div>').append(statementNodes).html() || '';

  let statement = bodyHtml;
  let inputFormat = inputHtml.replace(/<div class="section-title">Input<\/div>/g, '');
  let outputFormat = outputHtml.replace(/<div class="section-title">Output<\/div>/g, '');
  let hints = noteHtml ? noteHtml.replace(/<div class="section-title">Note<\/div>/g, '') : null;

  // Ensure content limits
  if (statement.length > 1000000) statement = statement.substring(0, 1000000) + '...';
  if (inputFormat && inputFormat.length > 16000) inputFormat = inputFormat.substring(0, 16000) + '...';
  if (outputFormat && outputFormat.length > 16000) outputFormat = outputFormat.substring(0, 16000) + '...';
  if (hints && hints.length > 16000) hints = hints.substring(0, 16000) + '...';

  // Test cases
  const testCases: any[] = [];
  const sampleTests = statementDiv.find('.sample-test');
  
  const inputs = sampleTests.find('.input pre');
  const outputs = sampleTests.find('.output pre');

  for (let i = 0; i < inputs.length; i++) {
    const inputContent = $(inputs[i]).text().trim();
    const outputContent = $(outputs[i]).text().trim();
    if (inputContent && outputContent) {
      testCases.push({
        input: inputContent,
        expectedOutput: outputContent,
        isHidden: false,
        points: 10
      });
    }
  }

  return {
    title,
    slug: `codeforces-${contestId}${index}`.toLowerCase(),
    statement: statement.trim(),
    difficulty,
    tags,
    inputFormat: inputFormat.trim() || null,
    outputFormat: outputFormat.trim() || null,
    constraints: null, // Codeforces usually bakes this into Input
    examples: [],
    hints: hints?.trim() || null,
    timeLimit: timeLimitMs,
    memoryLimit: memoryLimitKb,
    source: 'codeforces',
    sourceUrl: problemUrl,
    testCases
  };
}
