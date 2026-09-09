import axios from 'axios';
import * as cheerio from 'cheerio';
import { type NormalizedProblem } from '../../validations/importValidation';
import { logger } from '../../utils/logger';

const LEETCODE_GRAPHQL_URL = 'https://leetcode.com/graphql';

const getQuestionQuery = `
  query getQuestionDetail($titleSlug: String!) {
    question(titleSlug: $titleSlug) {
      title
      titleSlug
      content
      difficulty
      exampleTestcaseList
      topicTags {
        name
      }
    }
  }
`;

export async function fetchLeetCode(slug: string): Promise<NormalizedProblem> {
  const response = await axios.post(
    LEETCODE_GRAPHQL_URL,
    {
      query: getQuestionQuery,
      variables: { titleSlug: slug },
    },
    { timeout: 10_000 }
  );

  const question = response.data?.data?.question;
  if (!question) {
    throw new Error(`LeetCode problem '${slug}' not found or inaccessible.`);
  }

  const { title, titleSlug, content, difficulty, topicTags } = question;

  const difficultyMap: Record<string, 'EASY' | 'MEDIUM' | 'HARD'> = {
    'Easy': 'EASY',
    'Medium': 'MEDIUM',
    'Hard': 'HARD'
  };
  const diff = difficultyMap[difficulty] || 'MEDIUM';

  const tags = topicTags?.map((tag: any) => tag.name).slice(0, 10) || [];

  const testCases: any[] = [];
  let constraints = null;
  
  if (content) {
    const $ = cheerio.load(content);
    
    let exampleIndex = 0;
    // Try the newer LeetCode format: .example-block with .example-io spans
    $('.example-block').each((_, el) => {
      const outputs = $(el).find('strong:contains("Output:")').parent().find('.example-io').text();
      
      if (outputs) {
        const cleanInput = question.exampleTestcaseList?.[exampleIndex] || '';
        testCases.push({
          input: cleanInput,
          expectedOutput: outputs.trim(),
          isHidden: false,
          points: 10
        });
        exampleIndex++;
      }
    });

    // Fallback to older format: <pre> blocks
    if (testCases.length === 0) {
      $('pre').each((_, el) => {
        const text = $(el).text();
        const outputMatch = text.match(/Output:\s*(.*?)(?:\n\s*Explanation:|$)/s);
        
        if (outputMatch) {
          const cleanInput = question.exampleTestcaseList?.[exampleIndex] || '';
          testCases.push({
            input: cleanInput,
            expectedOutput: outputMatch[1].trim(),
            isHidden: false,
            points: 10
          });
          exampleIndex++;
        }
      });
    }

    // Parse constraints
    const constraintsHeader = $('strong:contains("Constraints:")').parent();
    if (constraintsHeader.length) {
      const ul = constraintsHeader.next('ul');
      if (ul.length) {
        constraints = `<ul>\n${ul.html()?.trim()}\n</ul>`;
      }
    }
  }

  let statement = content || `Check LeetCode for problem statement: https://leetcode.com/problems/${titleSlug}/`;
  if (statement.length > 1000000) {
    logger.warn({ slug: titleSlug }, 'LeetCode problem statement truncated (exceeded 1MB limit)');
    statement = statement.substring(0, 1000000) + '...';
  }

  return {
    title,
    slug: titleSlug,
    statement,
    difficulty: diff,
    tags,
    inputFormat: null,
    outputFormat: null,
    constraints: constraints || null,
    examples: [],
    hints: null,
    timeLimit: 2000,
    memoryLimit: 262144,
    source: 'leetcode',
    sourceUrl: `https://leetcode.com/problems/${titleSlug}/`,
    testCases
  };
}
